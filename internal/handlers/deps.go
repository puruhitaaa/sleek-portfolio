package handlers

import (
	"context"
	"net/http"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/puruhitaaa/sleek-portfolio/internal/auth"
	"github.com/puruhitaaa/sleek-portfolio/internal/config"
	"github.com/puruhitaaa/sleek-portfolio/internal/db"
	"github.com/puruhitaaa/sleek-portfolio/internal/httpx"
	"github.com/puruhitaaa/sleek-portfolio/internal/ratelimit"
	"github.com/puruhitaaa/sleek-portfolio/internal/services"
)

// Deps holds injectable dependencies for handlers (defaults to real singletons).
type Deps struct {
	GetDB          func(ctx context.Context) (db.DB, error)
	AuthResolver   auth.Resolver
	HTTPClient     *http.Client
	Limiter        *ratelimit.SlidingWindowLimiter
	ListenBrainz   *services.ListenBrainzService
	ProjectHooksFn func(pool db.DB, cfg config.Env, client *http.Client) services.ProjectHooks
}

func DefaultDeps() Deps {
	return Deps{
		GetDB: func(ctx context.Context) (db.DB, error) {
			return db.Pool(ctx)
		},
		AuthResolver:   auth.DefaultResolver(),
		HTTPClient:     http.DefaultClient,
		Limiter:        ratelimit.DefaultLimiter,
		ListenBrainz:   services.DefaultListenBrainz,
		ProjectHooksFn: services.DefaultProjectHooks,
	}
}

func (d Deps) withDefaults() Deps {
	def := DefaultDeps()
	if d.GetDB == nil {
		d.GetDB = def.GetDB
	}
	if d.AuthResolver == nil {
		d.AuthResolver = def.AuthResolver
	}
	if d.HTTPClient == nil {
		d.HTTPClient = def.HTTPClient
	}
	if d.Limiter == nil {
		d.Limiter = def.Limiter
	}
	if d.ListenBrainz == nil {
		d.ListenBrainz = def.ListenBrainz
	}
	if d.ProjectHooksFn == nil {
		d.ProjectHooksFn = def.ProjectHooksFn
	}
	return d
}

func validateStringLen(s string, minLen, maxLen int) bool {
	n := utf8.RuneCountInString(s)
	return n >= minLen && n <= maxLen
}

func parseLimitParam(raw string, defaultVal, minVal, maxVal int) (int, bool) {
	if strings.TrimSpace(raw) == "" {
		return defaultVal, true
	}
	v, err := strconv.Atoi(strings.TrimSpace(raw))
	if err != nil || v < minVal || v > maxVal {
		return 0, false
	}
	return v, true
}

func parseSortParam(raw string) (string, bool) {
	if strings.TrimSpace(raw) == "" {
		return "newest", true
	}
	if raw == "newest" || raw == "oldest" {
		return raw, true
	}
	return "", false
}

func parseIDParam(r *http.Request) (string, bool) {
	id := r.PathValue("id")
	if !validateStringLen(id, 1, 64) {
		return "", false
	}
	return id, true
}

func isAdminRequest(r *http.Request) bool {
	cfg := config.Load()
	return auth.IsUserAdmin(httpx.UserFromContext(r.Context()), cfg.AdminEmail)
}
