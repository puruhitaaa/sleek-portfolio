package security

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"net/http"
	"net/netip"
	"strings"

	"github.com/puruhitaaa/sleek-portfolio/internal/config"
)

func SanitizeCandidateIP(raw string) string {
	candidate := strings.TrimSpace(raw)
	if candidate == "" || strings.Contains(candidate, "%") {
		return ""
	}
	if strings.HasPrefix(candidate, "[") && strings.Contains(candidate, "]") {
		return ""
	}

	addr, err := netip.ParseAddr(candidate)
	if err != nil {
		return ""
	}
	// Strip IPv4-mapped IPv6 prefix (e.g. ::ffff:203.0.113.10 -> 203.0.113.10)
	if addr.Is4In6() {
		addr = addr.Unmap()
	}
	if addr.Is6() {
		return strings.ToLower(addr.String())
	}
	return addr.String()
}

// GetClientIP extracts the client IP from trusted edge headers only.
// Never trusts multi-hop client-supplied X-Forwarded-For directly.
func GetClientIP(r *http.Request, provider config.TrustedProxyProvider) string {
	switch provider {
	case config.ProxyNone:
		return "unknown"
	case config.ProxyCloudflare:
		if ip := SanitizeCandidateIP(r.Header.Get("cf-connecting-ip")); ip != "" {
			return ip
		}
		return "unknown"
	default:
		if vff := r.Header.Get("x-vercel-forwarded-for"); vff != "" {
			first := strings.Split(vff, ",")[0]
			if ip := SanitizeCandidateIP(first); ip != "" {
				return ip
			}
		}
		if realIP := SanitizeCandidateIP(r.Header.Get("x-real-ip")); realIP != "" {
			return realIP
		}
		return "unknown"
	}
}

// NormalizeIPForRateLimit returns IPv4 as-is and buckets IPv6 addresses to /64
// matching the format in src/lib/ratelimit.ts (e.g. "2001:db8:85a3:0::/64").
func NormalizeIPForRateLimit(ip string) string {
	cleaned := SanitizeCandidateIP(ip)
	if cleaned == "" {
		return "unknown"
	}
	addr, err := netip.ParseAddr(cleaned)
	if err != nil {
		return "unknown"
	}
	if addr.Is4() {
		return addr.String()
	}
	b := addr.As16()
	g0 := uint16(b[0])<<8 | uint16(b[1])
	g1 := uint16(b[2])<<8 | uint16(b[3])
	g2 := uint16(b[4])<<8 | uint16(b[5])
	g3 := uint16(b[6])<<8 | uint16(b[7])
	return fmt.Sprintf("%x:%x:%x:%x::/64", g0, g1, g2, g3)
}

// HashClientIP computes the 32-hex-char keyed HMAC-SHA256 digest of a client IP.
func HashClientIP(ip, secret string) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte("chat-ip-v1:" + ip))
	sum := hex.EncodeToString(mac.Sum(nil))
	if len(sum) > 32 {
		return sum[:32]
	}
	return sum
}
