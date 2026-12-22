package httpx

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/puruhitaaa/sleek-portfolio/internal/auth"
	"github.com/puruhitaaa/sleek-portfolio/internal/ratelimit"
)

func TestCORSAndOriginGuard(t *testing.T) {
	t.Setenv("NEXT_PUBLIC_FRONTEND_API_URL_PRODUCTION", "https://site.example")
	t.Setenv("CORS_ALLOWED_ORIGINS", "https://allowed.example")

	h := Chain(
		http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
		}),
		Recover(),
		CORS(),
		OriginGuard(),
	)

	// Trusted GET reflects origin.
	req := httptest.NewRequest(http.MethodGet, "https://site.example/api/bio", nil)
	req.Header.Set("Origin", "https://allowed.example")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || rec.Header().Get("Access-Control-Allow-Origin") != "https://allowed.example" {
		t.Fatalf("expected trusted CORS reflection, got code=%d header=%q", rec.Code, rec.Header().Get("Access-Control-Allow-Origin"))
	}

	// Untrusted GET does not reflect origin.
	reqBad := httptest.NewRequest(http.MethodGet, "https://site.example/api/bio", nil)
	reqBad.Header.Set("Origin", "https://evil.example")
	recBad := httptest.NewRecorder()
	h.ServeHTTP(recBad, reqBad)
	if recBad.Header().Get("Access-Control-Allow-Origin") != "" {
		t.Fatalf("untrusted origin must not be reflected: %q", recBad.Header().Get("Access-Control-Allow-Origin"))
	}

	// Untrusted POST blocked with 403.
	postBad := httptest.NewRequest(http.MethodPost, "https://site.example/api/posts", strings.NewReader(`{}`))
	postBad.Header.Set("Origin", "https://evil.example")
	recPostBad := httptest.NewRecorder()
	h.ServeHTTP(recPostBad, postBad)
	if recPostBad.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for evil origin POST, got %d", recPostBad.Code)
	}

	// Null origin blocked with 403.
	postNull := httptest.NewRequest(http.MethodPost, "https://site.example/api/posts", strings.NewReader(`{}`))
	postNull.Header.Set("Origin", "null")
	recNull := httptest.NewRecorder()
	h.ServeHTTP(recNull, postNull)
	if recNull.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for null origin POST, got %d", recNull.Code)
	}

	// Cross-site Sec-Fetch-Site blocked with 403.
	delCross := httptest.NewRequest(http.MethodDelete, "https://site.example/api/posts/p1", nil)
	delCross.Header.Set("Sec-Fetch-Site", "cross-site")
	recCross := httptest.NewRecorder()
	h.ServeHTTP(recCross, delCross)
	if recCross.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for cross-site DELETE, got %d", recCross.Code)
	}
}

func TestAuthAndRateLimitMiddleware(t *testing.T) {
	t.Setenv("ADMIN_EMAIL", "admin@example.com")
	lim := ratelimit.NewSlidingWindowLimiter()

	var mockData *auth.AuthData
	resolver := auth.ResolverFunc(func(ctx context.Context, r *http.Request) (*auth.AuthData, error) {
		return mockData, nil
	})

	h := Chain(
		http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
		}),
		OptionalAuth(resolver),
		RequireAdmin(),
		RateLimit(RateLimitConfig{Key: "test", Limit: 1, Window: time.Minute, Limiter: lim}),
	)

	// Unauthenticated -> 401.
	rec1 := httptest.NewRecorder()
	h.ServeHTTP(rec1, httptest.NewRequest(http.MethodGet, "https://site.example/api/test", nil))
	if rec1.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d", rec1.Code)
	}

	// Non-admin -> 403.
	mockData = &auth.AuthData{
		Session: &auth.Session{ID: "s1", UserID: "u1"},
		User:    &auth.User{ID: "u1", Email: "user@example.com", Role: "user"},
	}
	rec2 := httptest.NewRecorder()
	h.ServeHTTP(rec2, httptest.NewRequest(http.MethodGet, "https://site.example/api/test", nil))
	if rec2.Code != http.StatusForbidden {
		t.Fatalf("expected 403, got %d", rec2.Code)
	}

	// Admin -> 200 first time, 429 second time.
	mockData = &auth.AuthData{
		Session: &auth.Session{ID: "s2", UserID: "u2"},
		User:    &auth.User{ID: "u2", Email: "admin@example.com", Role: "admin"},
	}
	rec3 := httptest.NewRecorder()
	h.ServeHTTP(rec3, httptest.NewRequest(http.MethodGet, "https://site.example/api/test", nil))
	if rec3.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec3.Code)
	}
	rec4 := httptest.NewRecorder()
	h.ServeHTTP(rec4, httptest.NewRequest(http.MethodGet, "https://site.example/api/test", nil))
	if rec4.Code != http.StatusTooManyRequests || rec4.Header().Get("Retry-After") == "" {
		t.Fatalf("expected 429 with Retry-After, got code=%d retry=%q", rec4.Code, rec4.Header().Get("Retry-After"))
	}
}
