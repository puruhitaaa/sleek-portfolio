package chat

import (
	"context"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/puruhitaaa/sleek-portfolio/internal/config"
	"github.com/puruhitaaa/sleek-portfolio/internal/db"
	"github.com/puruhitaaa/sleek-portfolio/internal/httpx"
	"github.com/puruhitaaa/sleek-portfolio/internal/security"
)

type HandlerDeps struct {
	GetDB              func(ctx context.Context) (db.Querier, error)
	HTTPClient         *http.Client
	RateLimitState     *RateLimitState
	TurnstileVerifyURL string
	GeminiBaseURL      string
	NowFunc            func() time.Time
	LoadContextFn      func(ctx context.Context, q db.Querier) (LivePortfolioContext, error)
	VerifyTurnstileFn  func(ctx context.Context, client *http.Client, params VerifyTurnstileParams) VerifyTurnstileResult
	ClassifyFn         func(ctx context.Context, cfg config.Env, client *http.Client, params DecisionParams) DecisionResult
	GenerateFn         func(ctx context.Context, cfg config.Env, client *http.Client, params GenerationParams) GenerationResult
	CheckEndpointRLFn  func(ctx context.Context, q db.Querier, ipHash string, isUnknownInProd bool, limits RateLimitLimits, now time.Time) (RateLimitDecision, error)
	CheckLlmRLFn       func(ctx context.Context, q db.Querier, ipHash string, limits RateLimitLimits, now time.Time) (RateLimitDecision, error)
	CleanupExpiredFn   func(ctx context.Context, q db.Querier, now time.Time)
}

func DefaultHandlerDeps() HandlerDeps {
	rl := DefaultRateLimitState
	return HandlerDeps{
		GetDB: func(ctx context.Context) (db.Querier, error) {
			return db.Pool(ctx)
		},
		HTTPClient:        http.DefaultClient,
		RateLimitState:    rl,
		NowFunc:           time.Now,
		LoadContextFn:     LoadLivePortfolioContext,
		VerifyTurnstileFn: VerifyTurnstileToken,
		ClassifyFn:        ClassifyMessageWithDecisionAPI,
		GenerateFn:        GeneratePortfolioReply,
		CheckEndpointRLFn: rl.CheckEndpointRateLimit,
		CheckLlmRLFn:      rl.CheckLlmRateLimit,
		CleanupExpiredFn:  rl.MaybeCleanupExpired,
	}
}

func (d HandlerDeps) withDefaults() HandlerDeps {
	def := DefaultHandlerDeps()
	if d.RateLimitState == nil {
		d.RateLimitState = def.RateLimitState
	}
	if d.GetDB == nil {
		d.GetDB = def.GetDB
	}
	if d.HTTPClient == nil {
		d.HTTPClient = def.HTTPClient
	}
	if d.NowFunc == nil {
		d.NowFunc = def.NowFunc
	}
	if d.LoadContextFn == nil {
		d.LoadContextFn = def.LoadContextFn
	}
	if d.VerifyTurnstileFn == nil {
		d.VerifyTurnstileFn = def.VerifyTurnstileFn
	}
	if d.ClassifyFn == nil {
		d.ClassifyFn = def.ClassifyFn
	}
	if d.GenerateFn == nil {
		d.GenerateFn = def.GenerateFn
	}
	if d.CheckEndpointRLFn == nil {
		d.CheckEndpointRLFn = d.RateLimitState.CheckEndpointRateLimit
	}
	if d.CheckLlmRLFn == nil {
		d.CheckLlmRLFn = d.RateLimitState.CheckLlmRateLimit
	}
	if d.CleanupExpiredFn == nil {
		d.CleanupExpiredFn = d.RateLimitState.MaybeCleanupExpired
	}
	return d
}

type chatRequestBody struct {
	Message           string `json:"message"`
	TurnstileToken    string `json:"turnstileToken"`
	ConversationToken string `json:"conversationToken,omitempty"`
	Website           string `json:"website,omitempty"`
}

type chatResponseBody struct {
	Reply             string   `json:"reply"`
	Refused           bool     `json:"refused"`
	Reason            string   `json:"reason,omitempty"`
	Links             []string `json:"links,omitempty"`
	ConversationToken string   `json:"conversationToken,omitempty"`
}

func isTrustedChatOrigin(r *http.Request, cfg config.Env) bool {
	allowed := security.BuildAllowedOrigins(cfg)

	if vals, ok := r.Header["Origin"]; ok && len(vals) > 0 {
		origin := security.NormalizeOrigin(vals[0])
		if origin == "" {
			return false
		}
		_, trusted := allowed[origin]
		return trusted
	}

	fetchSite := strings.ToLower(r.Header.Get("Sec-Fetch-Site"))
	if fetchSite == "cross-site" {
		return false
	}

	if vals, ok := r.Header["Referer"]; ok && len(vals) > 0 {
		refOrigin := security.NormalizeOrigin(vals[0])
		if refOrigin == "" {
			return false
		}
		_, trusted := allowed[refOrigin]
		return trusted
	}

	// In production, block headerless POST requests unless explicit same-origin Sec-Fetch-Site.
	if cfg.IsProduction() {
		return fetchSite == "same-origin"
	}

	return true
}

func writeChatJSON(w http.ResponseWriter, status int, payload any, retryAfter string) {
	w.Header().Set("Cache-Control", "no-store")
	if retryAfter != "" {
		w.Header().Set("Retry-After", retryAfter)
	}
	httpx.WriteJSON(w, status, payload)
}

func NewHandler(deps HandlerDeps) http.Handler {
	d := deps.withDefaults()
	return httpx.Chain(
		http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Cache-Control", "no-store")
			cfg := config.Load()

			// Layer 0: Strict origin check (closes headerless-POST gap in production).
			if !isTrustedChatOrigin(r, cfg) {
				writeChatJSON(w, http.StatusForbidden, map[string]string{"message": "Forbidden: Untrusted origin"}, "")
				return
			}

			// Layer 0: Declared Content-Length pre-check + streaming MaxBytesReader guard.
			if r.ContentLength > MaxRawBodyBytes {
				writeChatJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"message": "Request payload too large."}, "")
				return
			}

			var body chatRequestBody
			if status, msg, ok := httpx.DecodeJSON(w, r, MaxRawBodyBytes, &body); !ok {
				writeChatJSON(w, status, map[string]string{"message": msg}, "")
				return
			}

			// Validate schema lengths matching Elysia t.Object constraints.
			if utf8.RuneCountInString(body.Message) < 1 || utf8.RuneCountInString(body.Message) > MaxMessageChars ||
				len(body.TurnstileToken) < 1 || len(body.TurnstileToken) > MaxTurnstileTokenChars ||
				len(body.ConversationToken) > MaxTokenChars ||
				utf8.RuneCountInString(body.Website) > 100 {
				writeChatJSON(w, http.StatusBadRequest, map[string]string{"message": "Please enter a valid question."}, "")
				return
			}

			// Layer 0: Fail closed if required secrets are unconfigured.
			if cfg.GeminiAPIKey == "" || cfg.TurnstileSecret == "" || cfg.TurnstileHostnames == "" {
				writeChatJSON(w, http.StatusServiceUnavailable, map[string]string{"message": UnavailableReply}, "")
				return
			}

			// Layer 0: Honeypot silently absorbs naive bot fills before any external call.
			if strings.TrimSpace(body.Website) != "" {
				writeChatJSON(w, http.StatusOK, chatResponseBody{
					Reply:   PolicyReply,
					Refused: true,
					Reason:  "policy",
				}, "")
				return
			}

			// Layer 0: Input normalization and control-char rejection.
			normalized := NormalizeVisitorMessage(body.Message)
			if !normalized.OK {
				writeChatJSON(w, http.StatusBadRequest, map[string]string{"message": "Please enter a valid question."}, "")
				return
			}

			// Layer 0b: Proxy-safe edge IP extraction, warm-instance fast-path, and concurrency guard.
			now := d.NowFunc()
			isProduction := cfg.IsProduction()
			clientIP := security.GetClientIP(r, cfg.TrustedProxyProvider)
			normalizedIP := security.NormalizeIPForRateLimit(clientIP)
			isUnknownInProd := isProduction && normalizedIP == "unknown"
			ipKeyInput := normalizedIP
			if normalizedIP == "unknown" && !isProduction {
				ipKeyInput = "local"
			}
			ipHash := security.HashClientIP(ipKeyInput, cfg.BetterAuthSecret)

			if retrySecs, blocked := d.RateLimitState.GetBlockedRetryAfterSeconds(BuildEndpointBucketKeys(ipHash), now); blocked {
				writeChatJSON(w, http.StatusTooManyRequests, map[string]string{"message": "Too many messages. Please try again later."}, strconv.Itoa(retrySecs))
				return
			}

			releaseSlot, acquired := d.RateLimitState.TryAcquireConcurrencySlot(ipHash)
			if !acquired {
				writeChatJSON(w, http.StatusTooManyRequests, map[string]string{"message": "Please wait for your previous message to finish."}, "2")
				return
			}
			defer releaseSlot()

			// Layer 1: Cloudflare Turnstile server-side Siteverify (fail closed).
			turnstileRes := d.VerifyTurnstileFn(r.Context(), d.HTTPClient, VerifyTurnstileParams{
				Token:         body.TurnstileToken,
				Secret:        cfg.TurnstileSecret,
				RawHostnames:  cfg.TurnstileHostnames,
				RemoteIP:      clientIP,
				IsProduction:  isProduction,
				SiteverifyURL: d.TurnstileVerifyURL,
			})
			if !turnstileRes.OK {
				if turnstileRes.Reason == "missing_config" {
					writeChatJSON(w, http.StatusServiceUnavailable, map[string]string{"message": UnavailableReply}, "")
					return
				}
				writeChatJSON(w, http.StatusForbidden, map[string]string{"message": "Verification failed. Please try again."}, "")
				return
			}

			// Layer 2: Persistent PostgreSQL endpoint rate limit.
			limits := RateLimitLimits{
				EndpointIpRPM: cfg.ChatEndpointIpRPM,
				EndpointIpRPD: cfg.ChatEndpointIpRPD,
				IpRPM:         cfg.ChatIpRPM,
				IpRPD:         cfg.ChatIpRPD,
				GlobalRPM:     cfg.ChatGlobalRPM,
				GlobalRPD:     cfg.ChatGlobalRPD,
			}

			q, dbErr := d.GetDB(r.Context())
			if dbErr != nil {
				log.Printf("[chat] DB pool error: %v", dbErr)
				writeChatJSON(w, http.StatusServiceUnavailable, map[string]string{"message": UnavailableReply}, "")
				return
			}

			endpointLimit, err := d.CheckEndpointRLFn(r.Context(), q, ipHash, isUnknownInProd, limits, now)
			if err != nil {
				log.Printf("[chat] endpoint rate limit DB error: %v", err)
				writeChatJSON(w, http.StatusServiceUnavailable, map[string]string{"message": UnavailableReply}, "")
				return
			}

			d.CleanupExpiredFn(r.Context(), q, now)

			if !endpointLimit.Allowed {
				writeChatJSON(w, http.StatusTooManyRequests, map[string]string{"message": "Too many messages. Please try again later."}, strconv.Itoa(endpointLimit.RetryAfterSeconds))
				return
			}

			// Layer 3a: Local injection heuristic and bare greeting (0 DB content, 0 Gemini).
			if DetectPromptInjection(normalized.Text) {
				writeChatJSON(w, http.StatusOK, chatResponseBody{
					Reply:   PolicyReply,
					Refused: true,
					Reason:  "policy",
				}, "")
				return
			}

			if IsBareGreeting(normalized.Text) {
				writeChatJSON(w, http.StatusOK, chatResponseBody{
					Reply:   GreetingReply,
					Refused: false,
					Reason:  "greeting",
				}, "")
				return
			}

			// Load strictly live public DB snapshot (zero cache, zero static fallbacks).
			snapshot, err := d.LoadContextFn(r.Context(), q)
			if err != nil {
				log.Printf("[chat] live context DB error: %v", err)
				writeChatJSON(w, http.StatusServiceUnavailable, map[string]string{"message": UnavailableReply}, "")
				return
			}

			if snapshot.IsEmpty {
				writeChatJSON(w, http.StatusOK, chatResponseBody{
					Reply:   EmptyProfileReply,
					Refused: true,
					Reason:  "empty",
				}, "")
				return
			}

			// Layer 3b: Verify HMAC conversationToken and run local keyword/off-topic gate.
			history := VerifyConversationToken(body.ConversationToken, ipHash, cfg.BetterAuthSecret, now)
			if EvaluateLocalTopicGate(normalized.Text, snapshot.DynamicKeywords, len(history) > 0) == "off_topic" {
				writeChatJSON(w, http.StatusOK, chatResponseBody{
					Reply:   OffTopicReply,
					Refused: true,
					Reason:  "off_topic",
				}, "")
				return
			}

			// Layer 4: Semantic gate via gemini-decision-2 (0 output tokens, fail closed).
			lastUserMsg := ""
			if len(history) > 0 {
				lastUserMsg = history[len(history)-1].U
			}
			decision := d.ClassifyFn(r.Context(), cfg, d.HTTPClient, DecisionParams{
				Message:         normalized.Text,
				LastUserMessage: lastUserMsg,
				OwnerName:       snapshot.OwnerName,
				BaseURL:         d.GeminiBaseURL,
			})
			if !decision.OK {
				if decision.Reason == "rate_limited" {
					writeChatJSON(w, http.StatusTooManyRequests, map[string]string{"message": "Chat is busy right now. Please try again shortly."}, "60")
					return
				}
				writeChatJSON(w, http.StatusServiceUnavailable, map[string]string{"message": UnavailableReply}, "")
				return
			}
			if !decision.Allowed {
				reply := OffTopicReply
				reason := "off_topic"
				if decision.Reason == "injection" {
					reply = PolicyReply
					reason = "policy"
				}
				writeChatJSON(w, http.StatusOK, chatResponseBody{
					Reply:   reply,
					Refused: true,
					Reason:  reason,
				}, "")
				return
			}

			// Layer 5a: LLM quota check (warm fast-path + persistent atomic Postgres upsert).
			if retrySecs, blocked := d.RateLimitState.GetBlockedRetryAfterSeconds(BuildLlmBucketKeys(ipHash), now); blocked {
				writeChatJSON(w, http.StatusTooManyRequests, map[string]string{"message": "Too many messages. Please try again later."}, strconv.Itoa(retrySecs))
				return
			}

			llmLimit, err := d.CheckLlmRLFn(r.Context(), q, ipHash, limits, now)
			if err != nil {
				log.Printf("[chat] LLM rate limit DB error: %v", err)
				writeChatJSON(w, http.StatusServiceUnavailable, map[string]string{"message": UnavailableReply}, "")
				return
			}
			if !llmLimit.Allowed {
				writeChatJSON(w, http.StatusTooManyRequests, map[string]string{"message": "Too many messages. Please try again later."}, strconv.Itoa(llmLimit.RetryAfterSeconds))
				return
			}

			// Layer 5b: Grounded generation via Gemini Interactions API.
			generation := d.GenerateFn(r.Context(), cfg, d.HTTPClient, GenerationParams{
				Message:     normalized.Text,
				ContextText: snapshot.ContextText,
				OwnerName:   snapshot.OwnerName,
				History:     history,
				BaseURL:     d.GeminiBaseURL,
			})
			if !generation.OK {
				if generation.Reason == "rate_limited" {
					writeChatJSON(w, http.StatusTooManyRequests, map[string]string{"message": "Chat is busy right now. Please try again shortly."}, "60")
					return
				}
				writeChatJSON(w, http.StatusServiceUnavailable, map[string]string{"message": UnavailableReply}, "")
				return
			}

			// Layer 6: Output sanitization, leak redaction, verified DB links, signed token.
			safeReply := SanitizeModelReply(
				generation.Text,
				[]string{cfg.GeminiAPIKey, cfg.TurnstileSecret, cfg.BetterAuthSecret, cfg.DatabaseURL},
				GetSystemCanary(),
			)
			if safeReply == PolicyReply {
				writeChatJSON(w, http.StatusOK, chatResponseBody{
					Reply:   PolicyReply,
					Refused: true,
					Reason:  "policy",
				}, "")
				return
			}

			var links []string
			for _, link := range snapshot.AllowedLinks {
				if strings.Contains(safeReply, link) {
					links = append(links, link)
				}
			}

			nextTurns := append(append([]ConversationTurn(nil), history...), ConversationTurn{
				U: normalized.Text,
				A: safeReply,
			})
			nextToken := SignConversationToken(nextTurns, ipHash, cfg.BetterAuthSecret, now)

			writeChatJSON(w, http.StatusOK, chatResponseBody{
				Reply:             safeReply,
				Refused:           false,
				Links:             links,
				ConversationToken: nextToken,
			}, "")
		}),
		httpx.Recover(),
		httpx.CORS(),
	)
}
