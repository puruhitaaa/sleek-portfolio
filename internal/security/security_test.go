package security

import (
	"encoding/base64"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/puruhitaaa/sleek-portfolio/internal/config"
)

func TestSanitizeHTML(t *testing.T) {
	bioInput := `<p>Hello <script>alert(1)</script><img src="https://res.cloudinary.com/x.png"><a href="https://example.com" target="_blank">Link</a><a href="javascript:alert(1)">Bad</a><a href="https://ok.example" target="_top">Top</a></p>`
	bioOut := SanitizeBioHTML(bioInput)
	if strings.Contains(bioOut, "<script") || strings.Contains(bioOut, "alert(1)") {
		t.Fatalf("script not stripped: %s", bioOut)
	}
	if strings.Contains(bioOut, "<img") {
		t.Fatalf("img must not be allowed in bio: %s", bioOut)
	}
	if strings.Contains(bioOut, "javascript:") {
		t.Fatalf("javascript URL not stripped: %s", bioOut)
	}
	if !strings.Contains(bioOut, `rel="noopener noreferrer"`) || !strings.Contains(bioOut, `target="_blank"`) {
		t.Fatalf("target=_blank must enforce noopener noreferrer: %s", bioOut)
	}
	if strings.Contains(bioOut, `target="_top"`) {
		t.Fatalf("non-_blank target must be stripped: %s", bioOut)
	}

	postInput := `<p>Post</p><img src="https://res.cloudinary.com/demo/image.png" alt="ok" onerror="alert(1)"><img src="http://insecure.example/x.png" alt="bad">`
	postOut := SanitizePostHTML(postInput)
	if !strings.Contains(postOut, `src="https://res.cloudinary.com/demo/image.png"`) {
		t.Fatalf("https img src should be kept in posts: %s", postOut)
	}
	if strings.Contains(postOut, "onerror") {
		t.Fatalf("onerror must be stripped: %s", postOut)
	}
	if strings.Contains(postOut, "http://insecure.example") {
		t.Fatalf("non-https img src must be stripped in posts: %s", postOut)
	}

	plain := HTMLToPlainText("<p>I'm   <b>Baiq</b> &amp; friends!</p>")
	if plain != "I'm Baiq & friends!" {
		t.Fatalf("HTMLToPlainText = %q, want %q", plain, "I'm Baiq & friends!")
	}
}

func TestURLValidators(t *testing.T) {
	if !IsSafeHTTPURL("https://example.com/path") || !IsSafeHTTPURL("http://localhost:3000") {
		t.Fatal("expected valid http/https URLs")
	}
	if IsSafeHTTPURL("javascript:alert(1)") || IsSafeHTTPURL("https://evil.com\nfoo") || IsSafeHTTPURL("/relative") {
		t.Fatal("expected unsafe http URLs to fail")
	}

	if !IsSafeLinkURL("/posts/abc") || !IsSafeLinkURL("mailto:a@b.com") || !IsSafeLinkURL("tel:+62123") {
		t.Fatal("expected valid link URLs")
	}
	if IsSafeLinkURL("//evil.com") || IsSafeLinkURL("javascript:void(0)") {
		t.Fatal("expected unsafe link URLs to fail")
	}

	if !IsSafeAvatarURL("/assets/images/home-pic.webp") ||
		!IsSafeAvatarURL("https://res.cloudinary.com/demo/avatar.png") ||
		!IsSafeAvatarURL("https://lh3.googleusercontent.com/a/avatar") {
		t.Fatal("expected safe avatar URLs")
	}
	if IsSafeAvatarURL("/assets/../secret") ||
		IsSafeAvatarURL("http://res.cloudinary.com/demo/avatar.png") ||
		IsSafeAvatarURL("https://evil.example/avatar.png") {
		t.Fatal("expected unsafe avatar URLs to fail")
	}

	pubID := ExtractCloudinaryPublicID("https://res.cloudinary.com/dzxwzv1r5/image/upload/v1739641481/projects/my_img-1.webp", "projects")
	if pubID != "projects/my_img-1" {
		t.Fatalf("ExtractCloudinaryPublicID = %q, want %q", pubID, "projects/my_img-1")
	}
	if ExtractCloudinaryPublicID("https://evil.com/projects/x.png", "projects") != "" {
		t.Fatal("non-cloudinary host must return empty publicId")
	}
}

func TestValidateBase64Image(t *testing.T) {
	payload := base64.StdEncoding.EncodeToString([]byte("fake-png-bytes"))
	res := ValidateBase64Image("data:image/png;base64,"+payload, MaxImageUploadBytes)
	if !res.Valid || res.MimeType != "image/png" || res.ByteLength != len("fake-png-bytes") {
		t.Fatalf("unexpected valid base64 result: %+v", res)
	}

	bad := ValidateBase64Image("data:image/svg+xml;base64,"+payload, MaxImageUploadBytes)
	if bad.Valid {
		t.Fatal("svg data URL must be rejected")
	}

	oversized := ValidateBase64Image("data:image/png;base64,"+payload, 4)
	if oversized.Valid {
		t.Fatal("oversized base64 image must be rejected")
	}
}

func TestIPExtractionAndNormalization(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "https://site.example/api/test", nil)
	req.Header.Set("x-vercel-forwarded-for", "203.0.113.10, 10.0.0.1")
	req.Header.Set("x-forwarded-for", "1.2.3.4")
	if got := GetClientIP(req, config.ProxyVercel); got != "203.0.113.10" {
		t.Fatalf("vercel IP = %q, want 203.0.113.10", got)
	}

	xffOnly := httptest.NewRequest(http.MethodGet, "https://site.example/api/test", nil)
	xffOnly.Header.Set("x-forwarded-for", "1.2.3.4")
	if got := GetClientIP(xffOnly, config.ProxyVercel); got != "unknown" {
		t.Fatalf("x-forwarded-for must not be trusted: got %q", got)
	}

	cfReq := httptest.NewRequest(http.MethodGet, "https://site.example/api/test", nil)
	cfReq.Header.Set("cf-connecting-ip", "::ffff:198.51.100.7")
	if got := GetClientIP(cfReq, config.ProxyCloudflare); got != "198.51.100.7" {
		t.Fatalf("cloudflare mapped IPv4 = %q, want 198.51.100.7", got)
	}

	if got := NormalizeIPForRateLimit("2001:0db8:85a3:0000:0000:8a2e:0370:7334"); got != "2001:db8:85a3:0::/64" {
		t.Fatalf("NormalizeIPForRateLimit IPv6 = %q, want 2001:db8:85a3:0::/64", got)
	}
	if got := NormalizeIPForRateLimit("203.0.113.10"); got != "203.0.113.10" {
		t.Fatalf("NormalizeIPForRateLimit IPv4 = %q, want 203.0.113.10", got)
	}

	h := HashClientIP("203.0.113.10", "0123456789abcdef0123456789abcdef")
	if len(h) != 32 {
		t.Fatalf("expected 32-char IP hash, got %d (%q)", len(h), h)
	}
}
