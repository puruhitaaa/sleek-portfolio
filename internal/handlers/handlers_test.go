package handlers

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/puruhitaaa/sleek-portfolio/internal/auth"
	"github.com/puruhitaaa/sleek-portfolio/internal/db"
	"github.com/puruhitaaa/sleek-portfolio/internal/ratelimit"
)

type stubRow struct {
	scanFn func(dest ...any) error
}

func (s stubRow) Scan(dest ...any) error {
	if s.scanFn != nil {
		return s.scanFn(dest...)
	}
	return pgx.ErrNoRows
}

type stubDB struct {
	queryRowFn func(ctx context.Context, sql string, args ...any) pgx.Row
}

func (s *stubDB) Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error) {
	return nil, pgx.ErrNoRows
}
func (s *stubDB) QueryRow(ctx context.Context, sql string, args ...any) pgx.Row {
	if s.queryRowFn != nil {
		return s.queryRowFn(ctx, sql, args...)
	}
	return stubRow{}
}
func (s *stubDB) Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error) {
	return pgconn.CommandTag{}, nil
}
func (s *stubDB) Begin(ctx context.Context) (pgx.Tx, error) {
	return nil, pgx.ErrTxClosed
}

func TestSecurityRouteAccessControls(t *testing.T) {
	t.Setenv("NODE_ENV", "production")
	t.Setenv("ADMIN_EMAIL", "admin@example.com")
	t.Setenv("NEXT_PUBLIC_FRONTEND_API_URL_PRODUCTION", "https://site.example")

	var currentAuth *auth.AuthData
	deps := Deps{
		GetDB: func(ctx context.Context) (db.DB, error) {
			return &stubDB{
				queryRowFn: func(ctx context.Context, sql string, args ...any) pgx.Row {
					if strings.Contains(sql, "FROM posts") {
						return stubRow{scanFn: func(dest ...any) error {
							*(dest[0].(*string)) = "post-1"
							*(dest[1].(*string)) = "Draft Post"
							*(dest[2].(*string)) = "<p>Draft</p>"
							f := false
							*(dest[4].(**bool)) = &f
							*(dest[5].(**bool)) = &f
							return nil
						}}
					}
					return stubRow{}
				},
			}, nil
		},
		AuthResolver: auth.ResolverFunc(func(ctx context.Context, r *http.Request) (*auth.AuthData, error) {
			return currentAuth, nil
		}),
		Limiter: ratelimit.NewSlidingWindowLimiter(),
	}

	// Non-admin user blocked with 403 on PUT /api/bio.
	currentAuth = &auth.AuthData{
		Session: &auth.Session{ID: "s2", UserID: "u2"},
		User:    &auth.User{ID: "u2", Email: "user@example.com", Role: "user", Name: "Regular"},
	}
	bioReq := httptest.NewRequest(http.MethodPut, "https://site.example/api/bio", strings.NewReader(`{"greeting":"Hacked"}`))
	bioReq.Header.Set("Content-Type", "application/json")
	bioReq.Header.Set("Origin", "https://site.example")
	bioRec := httptest.NewRecorder()
	BioPut(deps).ServeHTTP(bioRec, bioReq)
	if bioRec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for non-admin PUT /api/bio, got %d", bioRec.Code)
	}
	var errBody map[string]string
	_ = json.NewDecoder(bioRec.Body).Decode(&errBody)
	if strings.Contains(errBody["message"], "admin@example.com") {
		t.Fatalf("403 body must not leak admin email: %+v", errBody)
	}

	// Non-admin user blocked with 403 on POST /api/cloudinary/upload.
	upReq := httptest.NewRequest(http.MethodPost, "https://site.example/api/cloudinary/upload", strings.NewReader(`{"image":"data:image/png;base64,AAAA","folder":"projects"}`))
	upReq.Header.Set("Content-Type", "application/json")
	upReq.Header.Set("Origin", "https://site.example")
	upRec := httptest.NewRecorder()
	CloudinaryUpload(deps).ServeHTTP(upRec, upReq)
	if upRec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for non-admin cloudinary upload, got %d", upRec.Code)
	}

	// Unpublished post detail returns 404 to non-admin, 200 to admin.
	postReq := httptest.NewRequest(http.MethodGet, "https://site.example/api/posts/post-1", nil)
	postReq.SetPathValue("id", "post-1")
	postRec := httptest.NewRecorder()
	PostsGetByID(deps).ServeHTTP(postRec, postReq)
	if postRec.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for unpublished post to non-admin, got %d", postRec.Code)
	}
	if postRec.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("expected Cache-Control: no-store on post detail")
	}

	currentAuth = &auth.AuthData{
		Session: &auth.Session{ID: "s1", UserID: "u1"},
		User:    &auth.User{ID: "u1", Email: "admin@example.com", Role: "admin", Name: "Admin"},
	}
	adminPostRec := httptest.NewRecorder()
	PostsGetByID(deps).ServeHTTP(adminPostRec, postReq)
	if adminPostRec.Code != http.StatusOK {
		t.Fatalf("expected 200 for unpublished post to admin, got %d", adminPostRec.Code)
	}

	// GET /api/bio returns default bio when row does not exist.
	bioGetRec := httptest.NewRecorder()
	BioGet(deps).ServeHTTP(bioGetRec, httptest.NewRequest(http.MethodGet, "https://site.example/api/bio", nil))
	if bioGetRec.Code != http.StatusOK {
		t.Fatalf("expected 200 for default GET /api/bio, got %d", bioGetRec.Code)
	}
}
