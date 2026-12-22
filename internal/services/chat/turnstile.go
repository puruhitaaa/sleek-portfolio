package chat

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"net/url"
	"strings"
)

const defaultTurnstileSiteverifyURL = "https://challenges.cloudflare.com/turnstile/v0/siteverify"

type VerifyTurnstileParams struct {
	Token         string
	Secret        string
	RawHostnames  string
	RemoteIP      string
	IsProduction  bool
	SiteverifyURL string
}

type VerifyTurnstileResult struct {
	OK     bool
	Reason string // "missing_config" | "invalid_token" | "siteverify_error" | "verification_failed" | "action_mismatch" | "hostname_mismatch"
}

type turnstileResponse struct {
	Success    bool     `json:"success"`
	Action     string   `json:"action"`
	Hostname   string   `json:"hostname"`
	ErrorCodes []string `json:"error-codes"`
}

func ParseTurnstileHostnames(raw string, isProduction bool) (allowed map[string]struct{}, strippedLocalhost bool) {
	allowed = make(map[string]struct{})
	if strings.TrimSpace(raw) == "" {
		return allowed, false
	}
	for _, part := range strings.Split(raw, ",") {
		host := strings.ToLower(strings.TrimSpace(part))
		if host == "" {
			continue
		}
		if isProduction && (host == "localhost" || host == "127.0.0.1") {
			strippedLocalhost = true
			continue
		}
		allowed[host] = struct{}{}
	}
	return allowed, strippedLocalhost
}

func VerifyTurnstileToken(ctx context.Context, client *http.Client, params VerifyTurnstileParams) VerifyTurnstileResult {
	if params.Secret == "" || params.RawHostnames == "" {
		return VerifyTurnstileResult{OK: false, Reason: "missing_config"}
	}

	allowedHosts, stripped := ParseTurnstileHostnames(params.RawHostnames, params.IsProduction)
	if stripped {
		log.Printf("[turnstile] TURNSTILE_HOSTNAMES contained localhost/127.0.0.1 in production; rejected those entries.")
	}
	if len(allowedHosts) == 0 {
		return VerifyTurnstileResult{OK: false, Reason: "missing_config"}
	}

	if params.Token == "" || len(params.Token) > MaxTurnstileTokenChars {
		return VerifyTurnstileResult{OK: false, Reason: "invalid_token"}
	}

	form := url.Values{}
	form.Set("secret", params.Secret)
	form.Set("response", params.Token)
	if params.RemoteIP != "" && params.RemoteIP != "unknown" {
		form.Set("remoteip", params.RemoteIP)
	}

	endpoint := params.SiteverifyURL
	if endpoint == "" {
		endpoint = defaultTurnstileSiteverifyURL
	}

	reqCtx, cancel := context.WithTimeout(ctx, TurnstileTimeout)
	defer cancel()

	req, err := http.NewRequestWithContext(reqCtx, http.MethodPost, endpoint, strings.NewReader(form.Encode()))
	if err != nil {
		return VerifyTurnstileResult{OK: false, Reason: "siteverify_error"}
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")

	if client == nil {
		client = http.DefaultClient
	}
	resp, err := client.Do(req)
	if err != nil {
		log.Printf("[turnstile] siteverify request failed: %v", err)
		return VerifyTurnstileResult{OK: false, Reason: "siteverify_error"}
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		log.Printf("[turnstile] siteverify HTTP error: %d", resp.StatusCode)
		return VerifyTurnstileResult{OK: false, Reason: "siteverify_error"}
	}

	var parsed turnstileResponse
	if err := json.NewDecoder(resp.Body).Decode(&parsed); err != nil {
		return VerifyTurnstileResult{OK: false, Reason: "siteverify_error"}
	}

	if !parsed.Success {
		log.Printf("[turnstile] verification failed: %s", strings.Join(parsed.ErrorCodes, ","))
		return VerifyTurnstileResult{OK: false, Reason: "verification_failed"}
	}

	if parsed.Action != TurnstileAction {
		log.Printf("[turnstile] action mismatch")
		return VerifyTurnstileResult{OK: false, Reason: "action_mismatch"}
	}

	if _, ok := allowedHosts[strings.ToLower(parsed.Hostname)]; !ok {
		log.Printf("[turnstile] hostname mismatch")
		return VerifyTurnstileResult{OK: false, Reason: "hostname_mismatch"}
	}

	return VerifyTurnstileResult{OK: true}
}
