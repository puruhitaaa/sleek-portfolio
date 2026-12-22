package httpx

import (
	"context"
	"log"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/puruhitaaa/sleek-portfolio/internal/auth"
	"github.com/puruhitaaa/sleek-portfolio/internal/config"
	"github.com/puruhitaaa/sleek-portfolio/internal/ratelimit"
	"github.com/puruhitaaa/sleek-portfolio/internal/security"
)

type contextKey string

const authContextKey contextKey = "auth_data"

func WithAuthData(ctx context.Context, data *auth.AuthData) context.Context {
	return context.WithValue(ctx, authContextKey, data)
}

func AuthFromContext(ctx context.Context) *auth.AuthData {
	val, _ := ctx.Value(authContextKey).(*auth.AuthData)
	return val
}

func UserFromContext(ctx context.Context) *auth.User {
	data := AuthFromContext(ctx)
	if data == nil {
		return nil
	}
	return data.User
}

type Middleware func(http.Handler) http.Handler

func Chain(h http.Handler, mws ...Middleware) http.Handler {
	for i := len(mws) - 1; i >= 0; i-- {
		h = mws[i](h)
	}
	return h
}

// Recover guards the shared production Go process against handler panics.
func Recover() Middleware {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			defer func() {
				if rec := recover(); rec != nil {
					log.Printf("[go-route] panic recovered on %s %s: %v", r.Method, r.URL.Path, rec)
					WriteError(w, http.StatusInternalServerError, "Internal server error")
				}
			}()
			next.ServeHTTP(w, r)
		})
	}
}

// ApplyCORSHeaders sets CORS headers when the request Origin is in the allowlist.
func ApplyCORSHeaders(w http.ResponseWriter, r *http.Request, allowed map[string]struct{}) {
	appendVary(w.Header(), "Origin")
	originHeader := r.Header.Get("Origin")
	if originHeader == "" {
		return
	}
	normalized := security.NormalizeOrigin(originHeader)
	if normalized == "" {
		return
	}
	if _, ok := allowed[normalized]; !ok {
		return
	}
	w.Header().Set("Access-Control-Allow-Origin", normalized)
	w.Header().Set("Access-Control-Allow-Credentials", "true")
	w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
	w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization")
	w.Header().Set("Access-Control-Expose-Headers", "Retry-After")
}

// HandleOptions handles explicit CORS preflight requests on Go routes.
func HandleOptions(w http.ResponseWriter, r *http.Request, allowMethods string) {
	cfg := config.Load()
	ApplyCORSHeaders(w, r, security.BuildAllowedOrigins(cfg))
	if allowMethods != "" {
		w.Header().Set("Allow", allowMethods)
	}
	w.WriteHeader(http.StatusNoContent)
}

func CORS() Middleware {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			cfg := config.Load()
			ApplyCORSHeaders(w, r, security.BuildAllowedOrigins(cfg))
			if strings.EqualFold(r.Method, http.MethodOptions) {
				w.WriteHeader(http.StatusNoContent)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

func isStateChangingMethod(method string) bool {
	switch strings.ToUpper(method) {
	case http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete:
		return true
	default:
		return false
	}
}

// OriginGuard enforces CSRF Origin / Sec-Fetch-Site / Referer checks on state-changing requests,
// matching src/server/elysia/index.ts.
func OriginGuard() Middleware {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if !isStateChangingMethod(r.Method) {
				next.ServeHTTP(w, r)
				return
			}

			cfg := config.Load()
			allowed := security.BuildAllowedOrigins(cfg)

			if originVals, present := r.Header["Origin"]; present && len(originVals) > 0 {
				origin := security.NormalizeOrigin(originVals[0])
				if origin == "" {
					WriteError(w, http.StatusForbidden, "Forbidden: Untrusted origin")
					return
				}
				if _, ok := allowed[origin]; !ok {
					WriteError(w, http.StatusForbidden, "Forbidden: Untrusted origin")
					return
				}
				next.ServeHTTP(w, r)
				return
			}

			if strings.EqualFold(r.Header.Get("Sec-Fetch-Site"), "cross-site") {
				WriteError(w, http.StatusForbidden, "Forbidden: Cross-site request blocked")
				return
			}

			if refererVals, present := r.Header["Referer"]; present && len(refererVals) > 0 {
				refOrigin := security.NormalizeOrigin(refererVals[0])
				if refOrigin == "" {
					WriteError(w, http.StatusForbidden, "Forbidden: Untrusted referer")
					return
				}
				if _, ok := allowed[refOrigin]; !ok {
					WriteError(w, http.StatusForbidden, "Forbidden: Untrusted referer")
					return
				}
			}

			next.ServeHTTP(w, r)
		})
	}
}

// OptionalAuth resolves the Better Auth session if present and stores it in context.
func OptionalAuth(resolver auth.Resolver) Middleware {
	if resolver == nil {
		resolver = auth.DefaultResolver()
	}
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			data, err := resolver.Resolve(r.Context(), r)
			if err != nil {
				log.Printf("[auth] session resolution error: %v", err)
			}
			if data != nil {
				r = r.WithContext(WithAuthData(r.Context(), data))
			}
			next.ServeHTTP(w, r)
		})
	}
}

// RequireAuth rejects unauthenticated requests with 401.
func RequireAuth() Middleware {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			data := AuthFromContext(r.Context())
			if data == nil || data.Session == nil || data.User == nil {
				WriteError(w, http.StatusUnauthorized, "Unauthorized")
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

// RequireAdmin rejects unauthenticated requests with 401 and non-admins with 403.
func RequireAdmin() Middleware {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			data := AuthFromContext(r.Context())
			if data == nil || data.Session == nil || data.User == nil {
				WriteError(w, http.StatusUnauthorized, "Unauthorized")
				return
			}
			cfg := config.Load()
			if !auth.IsUserAdmin(data.User, cfg.AdminEmail) {
				WriteError(w, http.StatusForbidden, "Forbidden")
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

type RateLimitConfig struct {
	Key     string
	Limit   int
	Window  time.Duration
	Limiter *ratelimit.SlidingWindowLimiter
}

// RateLimit enforces per-user (when authenticated) or per-client-IP sliding window limits.
func RateLimit(rlCfg RateLimitConfig) Middleware {
	limiter := rlCfg.Limiter
	if limiter == nil {
		limiter = ratelimit.DefaultLimiter
	}
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			cfg := config.Load()
			var identifier string
			if user := UserFromContext(r.Context()); user != nil && user.ID != "" {
				identifier = "user:" + user.ID
			} else {
				identifier = "ip:" + security.GetClientIP(r, cfg.TrustedProxyProvider)
			}

			res := limiter.Check(rlCfg.Key+":"+identifier, ratelimit.Options{
				Limit:  rlCfg.Limit,
				Window: rlCfg.Window,
			})
			if !res.Success {
				retryAfter := int(math.Ceil(time.Until(res.Reset).Seconds()))
				if retryAfter < 1 {
					retryAfter = 1
				}
				w.Header().Set("Retry-After", strconv.Itoa(retryAfter))
				WriteError(w, http.StatusTooManyRequests, "Too many requests. Please try again later.")
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

func appendVary(h http.Header, token string) {
	existing := h.Get("Vary")
	if existing == "" {
		h.Set("Vary", token)
		return
	}
	for _, part := range strings.Split(existing, ",") {
		if strings.EqualFold(strings.TrimSpace(part), token) {
			return
		}
	}
	h.Set("Vary", existing+", "+token)
}
