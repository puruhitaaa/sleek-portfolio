package router

import (
	"net/http"
	"runtime"
	"sort"
	"strings"

	"github.com/puruhitaaa/sleek-portfolio/internal/config"
	"github.com/puruhitaaa/sleek-portfolio/internal/handlers"
	"github.com/puruhitaaa/sleek-portfolio/internal/httpx"
	"github.com/puruhitaaa/sleek-portfolio/internal/security"
	"github.com/puruhitaaa/sleek-portfolio/internal/services/chat"
)

// Deps holds injectable dependencies for all API routes served by the Go router.
type Deps struct {
	Handlers handlers.Deps
	Chat     chat.HandlerDeps
}

// DefaultDeps returns production runtime dependencies backed by shared singletons.
func DefaultDeps() Deps {
	return Deps{
		Handlers: handlers.DefaultDeps(),
		Chat:     chat.DefaultHandlerDeps(),
	}
}

// New builds the unified net/http handler for all Go-backed portfolio API endpoints.
// Static Next.js routes (/api/auth/[...all] and /api/mcp) take precedence at the
// App Router layer before requests fall through to src/app/api/[[...slug]]/route.go.
func New(deps Deps) http.Handler {
	mux := http.NewServeMux()

	registerRoute(mux, "/api/health", map[string]http.Handler{
		http.MethodGet: healthHandler(),
	})

	registerRoute(mux, "/api/bio", map[string]http.Handler{
		http.MethodGet: handlers.BioGet(deps.Handlers),
		http.MethodPut: handlers.BioPut(deps.Handlers),
	})

	registerRoute(mux, "/api/guestbook", map[string]http.Handler{
		http.MethodGet:  handlers.GuestbookList(deps.Handlers),
		http.MethodPost: handlers.GuestbookCreate(deps.Handlers),
	})
	registerRoute(mux, "/api/guestbook/{id}", map[string]http.Handler{
		http.MethodPut:    handlers.GuestbookUpdate(deps.Handlers),
		http.MethodDelete: handlers.GuestbookDelete(deps.Handlers),
	})

	registerRoute(mux, "/api/logs", map[string]http.Handler{
		http.MethodGet:  handlers.LogsList(deps.Handlers),
		http.MethodPost: handlers.LogsCreate(deps.Handlers),
	})
	registerRoute(mux, "/api/logs/{id}", map[string]http.Handler{
		http.MethodPut:    handlers.LogsUpdate(deps.Handlers),
		http.MethodDelete: handlers.LogsDelete(deps.Handlers),
	})
	registerRoute(mux, "/api/logs/{id}/publish", map[string]http.Handler{
		http.MethodPatch: handlers.LogsTogglePublish(deps.Handlers),
	})

	registerRoute(mux, "/api/posts", map[string]http.Handler{
		http.MethodGet:  handlers.PostsList(deps.Handlers),
		http.MethodPost: handlers.PostsCreate(deps.Handlers),
	})
	registerRoute(mux, "/api/posts/{id}", map[string]http.Handler{
		http.MethodGet:    handlers.PostsGetByID(deps.Handlers),
		http.MethodPut:    handlers.PostsUpdate(deps.Handlers),
		http.MethodDelete: handlers.PostsDelete(deps.Handlers),
	})
	registerRoute(mux, "/api/posts/{id}/pin", map[string]http.Handler{
		http.MethodPatch: handlers.PostsTogglePin(deps.Handlers),
	})
	registerRoute(mux, "/api/posts/{id}/publish", map[string]http.Handler{
		http.MethodPatch: handlers.PostsTogglePublish(deps.Handlers),
	})

	registerRoute(mux, "/api/projects", map[string]http.Handler{
		http.MethodGet:  handlers.ProjectsList(deps.Handlers),
		http.MethodPost: handlers.ProjectsCreate(deps.Handlers),
	})
	registerRoute(mux, "/api/projects/{id}", map[string]http.Handler{
		http.MethodPut:    handlers.ProjectsUpdate(deps.Handlers),
		http.MethodDelete: handlers.ProjectsDelete(deps.Handlers),
	})
	registerRoute(mux, "/api/projects/{id}/pin", map[string]http.Handler{
		http.MethodPatch: handlers.ProjectsTogglePin(deps.Handlers),
	})
	registerRoute(mux, "/api/projects/{id}/publish", map[string]http.Handler{
		http.MethodPatch: handlers.ProjectsTogglePublish(deps.Handlers),
	})

	registerRoute(mux, "/api/cloudinary/upload", map[string]http.Handler{
		http.MethodPost: handlers.CloudinaryUpload(deps.Handlers),
	})
	registerRoute(mux, "/api/cloudinary/delete", map[string]http.Handler{
		http.MethodPost: handlers.CloudinaryDelete(deps.Handlers),
	})

	registerRoute(mux, "/api/spotify/now-playing", map[string]http.Handler{
		http.MethodGet: handlers.SpotifyNowPlaying(deps.Handlers),
	})

	registerRoute(mux, "/api/chat", map[string]http.Handler{
		http.MethodPost: chat.NewHandler(deps.Chat),
	})

	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		cfg := config.Load()
		httpx.ApplyCORSHeaders(w, r, security.BuildAllowedOrigins(cfg))
		httpx.WriteError(w, http.StatusNotFound, "Not found")
	})

	return httpx.Chain(
		normalizeTrailingSlash(mux),
		httpx.Recover(),
	)
}

func healthHandler() http.Handler {
	return httpx.Chain(
		http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			cfg := config.Load()
			w.Header().Set("Cache-Control", "no-store")
			httpx.WriteJSON(w, http.StatusOK, map[string]any{
				"ok":        true,
				"runtime":   "go",
				"goVersion": runtime.Version(),
				"env":       cfg.NodeEnv,
				"sanitized": security.HTMLToPlainText("<p>ok</p>"),
			})
		}),
		httpx.Recover(),
		httpx.CORS(),
	)
}

func registerRoute(mux *http.ServeMux, path string, methodHandlers map[string]http.Handler) {
	allowMethods := make([]string, 0, len(methodHandlers)+2)
	hasHead := false
	hasGet := false

	for method, h := range methodHandlers {
		mux.Handle(method+" "+path, h)
		allowMethods = append(allowMethods, method)
		if method == http.MethodGet {
			hasGet = true
		}
		if method == http.MethodHead {
			hasHead = true
		}
	}

	if hasGet && !hasHead {
		allowMethods = append(allowMethods, http.MethodHead)
	}
	allowMethods = append(allowMethods, http.MethodOptions)
	sort.Strings(allowMethods)
	allowHeader := strings.Join(allowMethods, ", ")

	mux.HandleFunc(http.MethodOptions+" "+path, func(w http.ResponseWriter, r *http.Request) {
		httpx.HandleOptions(w, r, allowHeader)
	})

	mux.HandleFunc(path, func(w http.ResponseWriter, r *http.Request) {
		cfg := config.Load()
		httpx.ApplyCORSHeaders(w, r, security.BuildAllowedOrigins(cfg))
		w.Header().Set("Allow", allowHeader)
		httpx.WriteError(w, http.StatusMethodNotAllowed, "Method not allowed")
	})
}

func normalizeTrailingSlash(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if len(r.URL.Path) > 1 && strings.HasSuffix(r.URL.Path, "/") {
			rCopy := *r
			u := *r.URL
			trimmed := strings.TrimRight(u.Path, "/")
			if trimmed == "" {
				trimmed = "/"
			}
			u.Path = trimmed
			if u.RawPath != "" {
				rawTrimmed := strings.TrimRight(u.RawPath, "/")
				if rawTrimmed == "" {
					rawTrimmed = "/"
				}
				u.RawPath = rawTrimmed
			}
			rCopy.URL = &u
			next.ServeHTTP(w, &rCopy)
			return
		}
		next.ServeHTTP(w, r)
	})
}
