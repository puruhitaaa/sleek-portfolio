package security

import (
	"net/url"
	"strings"

	"github.com/puruhitaaa/sleek-portfolio/internal/config"
)

// NormalizeOrigin extracts the canonical origin (scheme://host[:non-default-port])
// matching JavaScript's `new URL(value).origin`.
func NormalizeOrigin(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || trimmed == "null" {
		return ""
	}
	parsed, err := url.Parse(trimmed)
	if err != nil || parsed.Host == "" {
		return ""
	}
	scheme := strings.ToLower(parsed.Scheme)
	if scheme != "http" && scheme != "https" {
		return ""
	}

	hostname := strings.ToLower(parsed.Hostname())
	port := parsed.Port()
	if (scheme == "http" && port == "80") || (scheme == "https" && port == "443") {
		port = ""
	}
	// Preserve IPv6 brackets when re-combining host.
	host := hostname
	if strings.Contains(hostname, ":") {
		host = "[" + hostname + "]"
	}
	if port != "" {
		host = host + ":" + port
	}
	return scheme + "://" + host
}

func ParseOriginList(raw string) []string {
	if strings.TrimSpace(raw) == "" {
		return nil
	}
	var origins []string
	for _, item := range strings.Split(raw, ",") {
		if origin := NormalizeOrigin(item); origin != "" {
			origins = append(origins, origin)
		}
	}
	return origins
}

func BuildAllowedOrigins(cfg config.Env) map[string]struct{} {
	set := make(map[string]struct{})
	for _, raw := range []string{
		cfg.FrontendAPIURLDev,
		cfg.FrontendAPIURLProd,
		cfg.BetterAuthURLDev,
		cfg.BetterAuthURLProd,
		cfg.CorsAllowedOrigins,
	} {
		for _, o := range ParseOriginList(raw) {
			set[o] = struct{}{}
		}
	}
	return set
}
