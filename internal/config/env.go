package config

import (
	"os"
	"strconv"
	"strings"
)

type TrustedProxyProvider string

const (
	ProxyVercel     TrustedProxyProvider = "vercel"
	ProxyCloudflare TrustedProxyProvider = "cloudflare"
	ProxyNone       TrustedProxyProvider = "none"
)

type Env struct {
	DatabaseURL          string
	NodeEnv              string
	CloudinaryCloudName  string
	CloudinaryAPIKey     string
	CloudinaryAPISecret  string
	BetterAuthSecret     string
	ListenBrainzUsername string
	ListenBrainzToken    string
	AdminEmail           string
	CorsAllowedOrigins   string
	CvSiteSyncURL        string
	CvSiteSyncSecret     string
	GeminiAPIKey         string
	GeminiModel          string
	GeminiDecisionModel  string
	TurnstileSecret      string
	TurnstileHostnames   string
	TrustedProxyProvider TrustedProxyProvider
	ChatIpRPM            int
	ChatIpRPD            int
	ChatEndpointIpRPM    int
	ChatEndpointIpRPD    int
	ChatGlobalRPM        int
	ChatGlobalRPD        int
	FrontendAPIURLDev    string
	FrontendAPIURLProd   string
	BetterAuthURLDev     string
	BetterAuthURLProd    string
	PgxSimpleProtocol    bool
}

var allowedGeminiModels = map[string]struct{}{
	"gemini-3.5-flash-lite": {},
	"gemini-3.1-flash-lite": {},
	"gemini-helium":         {},
	"gemini-3.6-flash":      {},
	"gemini-3.8-flash":      {},
	"gemini-4-hydrogen":     {},
}

var allowedDecisionModels = map[string]struct{}{
	"gemini-decision-2": {},
	"gemini-decision-1": {},
	"off":               {},
}

// Load reads the current process environment into a typed Env struct.
// Reading directly from process env keeps unit tests hermetic with t.Setenv
// and matches Next.js 16.5 route.go runtime environment semantics.
func Load() Env {
	nodeEnv := getEnvTrimmed("NODE_ENV")
	switch nodeEnv {
	case "development", "test", "production":
	default:
		// Vercel Go container functions do not always inject NODE_ENV=production,
		// so infer production mode from VERCEL_ENV / VERCEL when NODE_ENV is absent.
		vercelEnv := strings.ToLower(getEnvTrimmed("VERCEL_ENV"))
		if vercelEnv == "production" || vercelEnv == "preview" || getEnvTrimmed("VERCEL") == "1" {
			nodeEnv = "production"
		} else {
			nodeEnv = "development"
		}
	}

	geminiModel := getEnvTrimmed("GEMINI_MODEL")
	if _, ok := allowedGeminiModels[geminiModel]; !ok {
		geminiModel = "gemini-3.5-flash-lite"
	}

	decisionModel := getEnvTrimmed("GEMINI_DECISION_MODEL")
	if _, ok := allowedDecisionModels[decisionModel]; !ok {
		decisionModel = "gemini-decision-2"
	}

	proxyProvider := TrustedProxyProvider(strings.ToLower(getEnvTrimmed("TRUSTED_PROXY_PROVIDER")))
	switch proxyProvider {
	case ProxyVercel, ProxyCloudflare, ProxyNone:
	default:
		proxyProvider = ProxyVercel
	}

	simpleProtocol := strings.EqualFold(getEnvTrimmed("PGX_SIMPLE_PROTOCOL"), "true") ||
		getEnvTrimmed("PGX_SIMPLE_PROTOCOL") == "1"

	return Env{
		DatabaseURL:          getEnvTrimmed("DATABASE_URL"),
		NodeEnv:              nodeEnv,
		CloudinaryCloudName:  getEnvTrimmed("CLOUDINARY_CLOUD_NAME"),
		CloudinaryAPIKey:     getEnvTrimmed("CLOUDINARY_API_KEY"),
		CloudinaryAPISecret:  getEnvTrimmed("CLOUDINARY_API_SECRET"),
		BetterAuthSecret:     getEnvTrimmed("BETTER_AUTH_SECRET"),
		ListenBrainzUsername: getEnvTrimmed("LISTENBRAINZ_USERNAME"),
		ListenBrainzToken:    getEnvTrimmed("LISTENBRAINZ_TOKEN"),
		AdminEmail:           getEnvTrimmed("ADMIN_EMAIL"),
		CorsAllowedOrigins:   getEnvTrimmed("CORS_ALLOWED_ORIGINS"),
		CvSiteSyncURL:        getEnvTrimmed("CV_SITE_SYNC_URL"),
		CvSiteSyncSecret:     getEnvTrimmed("CV_SITE_SYNC_SECRET"),
		GeminiAPIKey:         getEnvTrimmed("GEMINI_API_KEY"),
		GeminiModel:          geminiModel,
		GeminiDecisionModel:  decisionModel,
		TurnstileSecret:      getEnvTrimmed("TURNSTILE_SECRET"),
		TurnstileHostnames:   getEnvTrimmed("TURNSTILE_HOSTNAMES"),
		TrustedProxyProvider: proxyProvider,
		ChatIpRPM:            getEnvIntClamped("CHAT_IP_RPM", 5, 1, 60),
		ChatIpRPD:            getEnvIntClamped("CHAT_IP_RPD", 25, 1, 500),
		ChatEndpointIpRPM:    getEnvIntClamped("CHAT_ENDPOINT_IP_RPM", 12, 1, 120),
		ChatEndpointIpRPD:    getEnvIntClamped("CHAT_ENDPOINT_IP_RPD", 60, 1, 1000),
		ChatGlobalRPM:        getEnvIntClamped("CHAT_GLOBAL_RPM", 10, 1, 200),
		ChatGlobalRPD:        getEnvIntClamped("CHAT_GLOBAL_RPD", 250, 1, 5000),
		FrontendAPIURLDev:    getEnvTrimmed("NEXT_PUBLIC_FRONTEND_API_URL_DEVELOPMENT"),
		FrontendAPIURLProd:   getEnvTrimmed("NEXT_PUBLIC_FRONTEND_API_URL_PRODUCTION"),
		BetterAuthURLDev:     getEnvTrimmed("NEXT_PUBLIC_BETTER_AUTH_URL_DEVELOPMENT"),
		BetterAuthURLProd:    getEnvTrimmed("NEXT_PUBLIC_BETTER_AUTH_URL_PRODUCTION"),
		PgxSimpleProtocol:    simpleProtocol,
	}
}

func (e Env) IsProduction() bool {
	return e.NodeEnv == "production"
}

func getEnvTrimmed(key string) string {
	return strings.TrimSpace(os.Getenv(key))
}

func getEnvIntClamped(key string, fallback, minVal, maxVal int) int {
	raw := getEnvTrimmed(key)
	if raw == "" {
		return fallback
	}
	parsed, err := strconv.Atoi(raw)
	if err != nil {
		return fallback
	}
	if parsed < minVal || parsed > maxVal {
		return fallback
	}
	return parsed
}
