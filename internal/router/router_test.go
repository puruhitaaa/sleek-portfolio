package router

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/puruhitaaa/sleek-portfolio/internal/auth"
	"github.com/puruhitaaa/sleek-portfolio/internal/handlers"
	"github.com/puruhitaaa/sleek-portfolio/internal/ratelimit"
	"github.com/puruhitaaa/sleek-portfolio/internal/services"
	"github.com/puruhitaaa/sleek-portfolio/internal/services/chat"
)

type stubAuthResolver struct {
	data *auth.AuthData
}

func (s stubAuthResolver) Resolve(_ context.Context, _ *http.Request) (*auth.AuthData, error) {
	return s.data, nil
}

func newTestRouter(t *testing.T) http.Handler {
	t.Helper()
	t.Setenv("NODE_ENV", "production")
	t.Setenv("BETTER_AUTH_SECRET", "0123456789abcdef0123456789abcdef")
	t.Setenv("NEXT_PUBLIC_FRONTEND_API_URL_PRODUCTION", "https://site.example")
	t.Setenv("LISTENBRAINZ_USERNAME", "")
	t.Setenv("GEMINI_API_KEY", "test-gemini")
	t.Setenv("TURNSTILE_SECRET", "test-turnstile")
	t.Setenv("TURNSTILE_HOSTNAMES", "site.example")

	return New(Deps{
		Handlers: handlers.Deps{
			AuthResolver: stubAuthResolver{data: nil},
			Limiter:      ratelimit.NewSlidingWindowLimiter(),
			ListenBrainz: services.NewListenBrainzService(http.DefaultClient),
		},
		Chat: chat.HandlerDeps{
			RateLimitState: chat.NewRateLimitState(),
		},
	})
}

func TestRouterDispatchesAllEndpointsAndCorsOptions(t *testing.T) {
	rtr := newTestRouter(t)

	// Health endpoint (including trailing slash normalization).
	for _, path := range []string{"/api/health", "/api/health/"} {
		req := httptest.NewRequest(http.MethodGet, "https://site.example"+path, nil)
		rec := httptest.NewRecorder()
		rtr.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("GET %s: got %d, want 200 (body=%s)", path, rec.Code, rec.Body.String())
		}
		var payload map[string]any
		if err := json.Unmarshal(rec.Body.Bytes(), &payload); err != nil {
			t.Fatalf("GET %s invalid JSON: %v", path, err)
		}
		if payload["ok"] != true || payload["runtime"] != "go" {
			t.Fatalf("GET %s unexpected payload: %+v", path, payload)
		}
	}

	// HEAD /api/health succeeds via GET handler.
	headReq := httptest.NewRequest(http.MethodHead, "https://site.example/api/health", nil)
	headRec := httptest.NewRecorder()
	rtr.ServeHTTP(headRec, headReq)
	if headRec.Code != http.StatusOK {
		t.Fatalf("HEAD /api/health: got %d, want 200", headRec.Code)
	}

	// Every registered route responds to OPTIONS with CORS + expected Allow header.
	optionsCases := []struct {
		path      string
		wantAllow string
	}{
		{"/api/health", "GET, HEAD, OPTIONS"},
		{"/api/bio", "GET, HEAD, OPTIONS, PUT"},
		{"/api/guestbook", "GET, HEAD, OPTIONS, POST"},
		{"/api/guestbook/abc123", "DELETE, OPTIONS, PUT"},
		{"/api/logs", "GET, HEAD, OPTIONS, POST"},
		{"/api/logs/abc123", "DELETE, OPTIONS, PUT"},
		{"/api/logs/abc123/publish", "OPTIONS, PATCH"},
		{"/api/posts", "GET, HEAD, OPTIONS, POST"},
		{"/api/posts/abc123", "DELETE, GET, HEAD, OPTIONS, PUT"},
		{"/api/posts/abc123/pin", "OPTIONS, PATCH"},
		{"/api/posts/abc123/publish", "OPTIONS, PATCH"},
		{"/api/projects", "GET, HEAD, OPTIONS, POST"},
		{"/api/projects/abc123", "DELETE, OPTIONS, PUT"},
		{"/api/projects/abc123/pin", "OPTIONS, PATCH"},
		{"/api/projects/abc123/publish", "OPTIONS, PATCH"},
		{"/api/cloudinary/upload", "OPTIONS, POST"},
		{"/api/cloudinary/delete", "OPTIONS, POST"},
		{"/api/spotify/now-playing", "GET, HEAD, OPTIONS"},
		{"/api/chat", "OPTIONS, POST"},
	}

	for _, tc := range optionsCases {
		req := httptest.NewRequest(http.MethodOptions, "https://site.example"+tc.path, nil)
		req.Header.Set("Origin", "https://site.example")
		rec := httptest.NewRecorder()
		rtr.ServeHTTP(rec, req)
		if rec.Code != http.StatusNoContent {
			t.Fatalf("OPTIONS %s: got %d, want 204", tc.path, rec.Code)
		}
		if got := rec.Header().Get("Allow"); got != tc.wantAllow {
			t.Fatalf("OPTIONS %s: Allow=%q, want %q", tc.path, got, tc.wantAllow)
		}
		if got := rec.Header().Get("Access-Control-Allow-Origin"); got != "https://site.example" {
			t.Fatalf("OPTIONS %s: ACAO=%q, want https://site.example", tc.path, got)
		}
	}
}

func TestRouterMethodNotAllowedAndNotFound(t *testing.T) {
	rtr := newTestRouter(t)

	// Known route with unsupported method -> 405 + Allow + JSON error.
	req405 := httptest.NewRequest(http.MethodDelete, "https://site.example/api/bio", nil)
	req405.Header.Set("Origin", "https://site.example")
	rec405 := httptest.NewRecorder()
	rtr.ServeHTTP(rec405, req405)
	if rec405.Code != http.StatusMethodNotAllowed {
		t.Fatalf("DELETE /api/bio: got %d, want 405", rec405.Code)
	}
	if got := rec405.Header().Get("Allow"); got != "GET, HEAD, OPTIONS, PUT" {
		t.Fatalf("DELETE /api/bio: Allow=%q, want GET, HEAD, OPTIONS, PUT", got)
	}
	if !strings.Contains(rec405.Body.String(), "Method not allowed") {
		t.Fatalf("DELETE /api/bio unexpected body: %s", rec405.Body.String())
	}

	// Unknown route -> 404 + JSON error.
	for _, path := range []string{"/api", "/api/", "/api/unknown", "/api/posts/a/b/c"} {
		req404 := httptest.NewRequest(http.MethodGet, "https://site.example"+path, nil)
		rec404 := httptest.NewRecorder()
		rtr.ServeHTTP(rec404, req404)
		if rec404.Code != http.StatusNotFound {
			t.Fatalf("GET %s: got %d, want 404 (body=%s)", path, rec404.Code, rec404.Body.String())
		}
	}
}

func TestRouterAuthOriginAndChatGuards(t *testing.T) {
	rtr := newTestRouter(t)

	// Unauthenticated protected mutation returns 401.
	protectedPaths := []struct {
		method string
		path   string
		body   string
	}{
		{http.MethodPut, "/api/bio", `{"name":"Test"}`},
		{http.MethodPost, "/api/posts", `{"title":"a","content":"b"}`},
		{http.MethodPut, "/api/posts/abc123", `{"title":"a","content":"b"}`},
		{http.MethodDelete, "/api/posts/abc123", ""},
		{http.MethodPatch, "/api/posts/abc123/pin", ""},
		{http.MethodPatch, "/api/posts/abc123/publish", ""},
		{http.MethodPost, "/api/logs", `{"title":"a","content":"b","category":"Update"}`},
		{http.MethodPut, "/api/logs/abc123", `{"title":"a","content":"b","category":"Update"}`},
		{http.MethodDelete, "/api/logs/abc123", ""},
		{http.MethodPatch, "/api/logs/abc123/publish", ""},
		{http.MethodPost, "/api/projects", `{}`},
		{http.MethodPut, "/api/projects/abc123", `{}`},
		{http.MethodDelete, "/api/projects/abc123", ""},
		{http.MethodPatch, "/api/projects/abc123/pin", ""},
		{http.MethodPatch, "/api/projects/abc123/publish", ""},
		{http.MethodPost, "/api/guestbook", `{"content":"hi"}`},
		{http.MethodPut, "/api/guestbook/abc123", `{"content":"hi"}`},
		{http.MethodDelete, "/api/guestbook/abc123", ""},
		{http.MethodPost, "/api/cloudinary/upload", `{}`},
		{http.MethodPost, "/api/cloudinary/delete", `{}`},
	}

	for _, tc := range protectedPaths {
		req := httptest.NewRequest(tc.method, "https://site.example"+tc.path, strings.NewReader(tc.body))
		req.Header.Set("Origin", "https://site.example")
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		rtr.ServeHTTP(rec, req)
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("%s %s (unauth): got %d, want 401 (body=%s)", tc.method, tc.path, rec.Code, rec.Body.String())
		}
	}

	// Untrusted origin blocked with 403.
	evilReq := httptest.NewRequest(http.MethodPost, "https://site.example/api/posts", strings.NewReader(`{"title":"x","content":"y"}`))
	evilReq.Header.Set("Origin", "https://evil.example")
	evilReq.Header.Set("Content-Type", "application/json")
	evilRec := httptest.NewRecorder()
	rtr.ServeHTTP(evilRec, evilReq)
	if evilRec.Code != http.StatusForbidden {
		t.Fatalf("POST /api/posts (evil origin): got %d, want 403", evilRec.Code)
	}

	// Chat honeypot works via unified router (including trailing slash /api/chat/).
	chatReq := httptest.NewRequest(http.MethodPost, "https://site.example/api/chat/", strings.NewReader(`{"message":"hello","turnstileToken":"tok","website":"spam.biz"}`))
	chatReq.Header.Set("Origin", "https://site.example")
	chatReq.Header.Set("Content-Type", "application/json")
	chatRec := httptest.NewRecorder()
	rtr.ServeHTTP(chatRec, chatReq)
	if chatRec.Code != http.StatusOK || !strings.Contains(chatRec.Body.String(), `"refused":true`) {
		t.Fatalf("POST /api/chat/ honeypot: got %d body=%s", chatRec.Code, chatRec.Body.String())
	}
}
