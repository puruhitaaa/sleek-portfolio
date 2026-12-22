package auth

import (
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"
)

func TestBetterAuthSignedCookieVerification(t *testing.T) {
	const secret = "0123456789abcdef0123456789abcdef"
	const rawToken = "4FMzhpYdKpCJh6WXJLqHEScD4LclkcmN"

	sig := MakeSignature(rawToken, secret)
	if len(sig) != 44 || sig[len(sig)-1] != '=' {
		t.Fatalf("expected 44-char base64 signature ending with '=', got %q (len=%d)", sig, len(sig))
	}

	encoded := url.QueryEscape(rawToken + "." + sig)
	got, ok := VerifySignedCookieValue(encoded, secret)
	if !ok || got != rawToken {
		t.Fatalf("VerifySignedCookieValue failed: got=%q ok=%v", got, ok)
	}

	// Tampered signature must fail.
	if _, ok := VerifySignedCookieValue(url.QueryEscape(rawToken+".AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="), secret); ok {
		t.Fatal("tampered signature must be rejected")
	}

	// Wrong secret must fail.
	if _, ok := VerifySignedCookieValue(encoded, "different-secret-0123456789abcdef"); ok {
		t.Fatal("wrong secret must be rejected")
	}

	// Missing dot must fail.
	if _, ok := VerifySignedCookieValue(rawToken, secret); ok {
		t.Fatal("unsigned raw token must be rejected")
	}

	// Secure cookie takes precedence over plain cookie.
	req := httptest.NewRequest(http.MethodGet, "https://site.example/api/bio", nil)
	req.AddCookie(&http.Cookie{Name: PlainSessionCookieName, Value: url.QueryEscape("other." + MakeSignature("other", secret))})
	req.AddCookie(&http.Cookie{Name: SecureSessionCookieName, Value: encoded})
	tok, ok := ExtractSessionToken(req, secret)
	if !ok || tok != rawToken {
		t.Fatalf("expected __Secure- cookie precedence, got %q ok=%v", tok, ok)
	}
}

func TestIsUserAdmin(t *testing.T) {
	if !IsUserAdmin(&User{Role: "admin", Email: "admin@example.com"}, "admin@example.com") {
		t.Fatal("matching admin email should succeed")
	}
	if !IsUserAdmin(&User{Role: "admin", Email: "ADMIN@EXAMPLE.COM"}, "admin@example.com") {
		t.Fatal("case-insensitive admin email should succeed")
	}
	if IsUserAdmin(&User{Role: "admin", Email: "attacker@example.com"}, "admin@example.com") {
		t.Fatal("mismatched admin email should be rejected")
	}
	if IsUserAdmin(&User{Role: "user", Email: "admin@example.com"}, "admin@example.com") {
		t.Fatal("non-admin role should be rejected")
	}
	if IsUserAdmin(nil, "admin@example.com") {
		t.Fatal("nil user should be rejected")
	}
}
