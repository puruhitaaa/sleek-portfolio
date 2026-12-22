package security

import (
	"net/url"
	"regexp"
	"strings"
)

const MaxImageUploadBytes = 5 * 1024 * 1024

var (
	cloudinaryPublicIDRe = regexp.MustCompile(`^(projects|posts|profile)/[A-Za-z0-9_-]{1,128}$`)
	extSuffixRe          = regexp.MustCompile(`\.[^.]+$`)

	trustedAvatarHosts = map[string]struct{}{
		"res.cloudinary.com":        {},
		"lh3.googleusercontent.com": {},
	}

	allowedCloudinaryFolders = map[string]struct{}{
		"projects": {},
		"posts":    {},
		"profile":  {},
	}
)

func IsAllowedCloudinaryFolder(folder string) bool {
	_, ok := allowedCloudinaryFolders[folder]
	return ok
}

func HasControlChars(s string) bool {
	for i := 0; i < len(s); i++ {
		c := s[i]
		if c <= 0x1F || c == 0x7F {
			return true
		}
	}
	return false
}

func IsSafeHTTPURL(value string) bool {
	trimmed := strings.TrimSpace(value)
	if trimmed == "" || HasControlChars(trimmed) {
		return false
	}
	parsed, err := url.Parse(trimmed)
	if err != nil || parsed.Host == "" {
		return false
	}
	scheme := strings.ToLower(parsed.Scheme)
	return scheme == "http" || scheme == "https"
}

func IsSafeLinkURL(value string) bool {
	trimmed := strings.TrimSpace(value)
	if trimmed == "" || HasControlChars(trimmed) {
		return false
	}
	if strings.HasPrefix(trimmed, "/") && !strings.HasPrefix(trimmed, "//") {
		return true
	}
	parsed, err := url.Parse(trimmed)
	if err != nil {
		return false
	}
	switch strings.ToLower(parsed.Scheme) {
	case "http", "https":
		return parsed.Host != ""
	case "mailto", "tel":
		return parsed.Opaque != "" || parsed.Path != ""
	default:
		return false
	}
}

func IsSafeAvatarURL(value string) bool {
	trimmed := strings.TrimSpace(value)
	if trimmed == "" || HasControlChars(trimmed) {
		return false
	}
	if strings.HasPrefix(trimmed, "/assets/") &&
		!strings.HasPrefix(trimmed, "//") &&
		!strings.Contains(trimmed, "..") {
		return true
	}
	parsed, err := url.Parse(trimmed)
	if err != nil {
		return false
	}
	if !strings.EqualFold(parsed.Scheme, "https") {
		return false
	}
	_, trusted := trustedAvatarHosts[strings.ToLower(parsed.Hostname())]
	return trusted
}

func IsValidCloudinaryPublicID(publicID string) bool {
	return publicID != "" && !HasControlChars(publicID) && cloudinaryPublicIDRe.MatchString(publicID)
}

func ExtractCloudinaryPublicID(imageURL, expectedFolder string) string {
	if imageURL == "" || HasControlChars(imageURL) {
		return ""
	}
	parsed, err := url.Parse(strings.TrimSpace(imageURL))
	if err != nil {
		return ""
	}
	if !strings.EqualFold(parsed.Scheme, "https") ||
		!strings.EqualFold(parsed.Hostname(), "res.cloudinary.com") {
		return ""
	}
	parts := strings.Split(parsed.Path, "/")
	var lastSegment string
	for i := len(parts) - 1; i >= 0; i-- {
		if parts[i] != "" {
			lastSegment = parts[i]
			break
		}
	}
	if lastSegment == "" {
		return ""
	}
	stem := extSuffixRe.ReplaceAllString(lastSegment, "")
	candidate := expectedFolder + "/" + stem
	if !IsValidCloudinaryPublicID(candidate) {
		return ""
	}
	return candidate
}
