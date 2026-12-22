package handlers

import (
	"net/http"
	"time"

	"github.com/puruhitaaa/sleek-portfolio/internal/config"
	"github.com/puruhitaaa/sleek-portfolio/internal/httpx"
	"github.com/puruhitaaa/sleek-portfolio/internal/services"
)

func validateProjectMutationBody(body services.ProjectMutationInput) bool {
	if !validateStringLen(body.Name, 1, 150) ||
		!validateStringLen(body.Description, 1, 2000) ||
		!validateStringLen(body.Image, 1, 2048) {
		return false
	}
	if body.ImageURL != nil && !validateStringLen(*body.ImageURL, 0, 2048) {
		return false
	}
	if body.WebsiteLink != nil && !validateStringLen(*body.WebsiteLink, 1, 2048) {
		return false
	}
	if body.GithubLink != nil && !validateStringLen(*body.GithubLink, 1, 2048) {
		return false
	}
	if body.YoutubeLink != nil && !validateStringLen(*body.YoutubeLink, 1, 2048) {
		return false
	}
	return true
}

func ProjectsList(deps Deps) http.Handler {
	d := deps.withDefaults()
	return httpx.Chain(
		http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Cache-Control", "no-store")
			q := r.URL.Query()

			limit, ok := parseLimitParam(q.Get("limit"), 10, 1, 100)
			if !ok {
				httpx.WriteError(w, http.StatusBadRequest, "Invalid limit parameter")
				return
			}
			cursor := q.Get("cursor")
			if cursor != "" && !validateStringLen(cursor, 1, 64) {
				httpx.WriteError(w, http.StatusBadRequest, "Invalid cursor parameter")
				return
			}
			sort, ok := parseSortParam(q.Get("sort"))
			if !ok {
				httpx.WriteError(w, http.StatusBadRequest, "Invalid sort parameter")
				return
			}

			pool, err := d.GetDB(r.Context())
			if err != nil {
				httpx.WriteError(w, http.StatusInternalServerError, "Database unavailable")
				return
			}

			res, err := services.ListProjects(r.Context(), pool, services.ListProjectsInput{
				Limit:              limit,
				Cursor:             cursor,
				Sort:               sort,
				IncludeUnpublished: isAdminRequest(r),
			})
			if err != nil {
				services.WriteError(w, err)
				return
			}
			httpx.WriteJSON(w, http.StatusOK, res)
		}),
		httpx.Recover(),
		httpx.CORS(),
		httpx.OptionalAuth(d.AuthResolver),
	)
}

func ProjectsCreate(deps Deps) http.Handler {
	d := deps.withDefaults()
	return httpx.Chain(
		http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			var body services.ProjectMutationInput
			if status, msg, ok := httpx.DecodeJSON(w, r, 128*1024, &body); !ok {
				httpx.WriteError(w, status, msg)
				return
			}
			if !validateProjectMutationBody(body) {
				httpx.WriteError(w, http.StatusBadRequest, "Invalid project payload")
				return
			}

			pool, err := d.GetDB(r.Context())
			if err != nil {
				httpx.WriteError(w, http.StatusInternalServerError, "Database unavailable")
				return
			}

			cfg := config.Load()
			created, err := services.CreateProject(r.Context(), pool, body, true, d.ProjectHooksFn(pool, cfg, d.HTTPClient))
			if err != nil {
				services.WriteError(w, err)
				return
			}
			httpx.WriteJSON(w, http.StatusOK, created)
		}),
		httpx.Recover(),
		httpx.CORS(),
		httpx.OriginGuard(),
		httpx.OptionalAuth(d.AuthResolver),
		httpx.RequireAdmin(),
		httpx.RateLimit(httpx.RateLimitConfig{
			Key:     "projects:mutate",
			Limit:   30,
			Window:  time.Minute,
			Limiter: d.Limiter,
		}),
	)
}

func ProjectsUpdate(deps Deps) http.Handler {
	d := deps.withDefaults()
	return httpx.Chain(
		http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			id, ok := parseIDParam(r)
			if !ok {
				httpx.WriteError(w, http.StatusBadRequest, "Invalid project ID")
				return
			}
			var body services.ProjectMutationInput
			if status, msg, ok := httpx.DecodeJSON(w, r, 128*1024, &body); !ok {
				httpx.WriteError(w, status, msg)
				return
			}
			if !validateProjectMutationBody(body) {
				httpx.WriteError(w, http.StatusBadRequest, "Invalid project payload")
				return
			}

			pool, err := d.GetDB(r.Context())
			if err != nil {
				httpx.WriteError(w, http.StatusInternalServerError, "Database unavailable")
				return
			}

			cfg := config.Load()
			updated, err := services.UpdateProject(r.Context(), pool, id, body, d.ProjectHooksFn(pool, cfg, d.HTTPClient))
			if err != nil {
				services.WriteError(w, err)
				return
			}
			httpx.WriteJSON(w, http.StatusOK, updated)
		}),
		httpx.Recover(),
		httpx.CORS(),
		httpx.OriginGuard(),
		httpx.OptionalAuth(d.AuthResolver),
		httpx.RequireAdmin(),
		httpx.RateLimit(httpx.RateLimitConfig{
			Key:     "projects:mutate",
			Limit:   30,
			Window:  time.Minute,
			Limiter: d.Limiter,
		}),
	)
}

func ProjectsTogglePin(deps Deps) http.Handler {
	d := deps.withDefaults()
	return httpx.Chain(
		http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			id, ok := parseIDParam(r)
			if !ok {
				httpx.WriteError(w, http.StatusBadRequest, "Invalid project ID")
				return
			}

			pool, err := d.GetDB(r.Context())
			if err != nil {
				httpx.WriteError(w, http.StatusInternalServerError, "Database unavailable")
				return
			}

			cfg := config.Load()
			updated, err := services.ToggleProjectPin(r.Context(), pool, id, d.ProjectHooksFn(pool, cfg, d.HTTPClient))
			if err != nil {
				services.WriteError(w, err)
				return
			}
			httpx.WriteJSON(w, http.StatusOK, updated)
		}),
		httpx.Recover(),
		httpx.CORS(),
		httpx.OriginGuard(),
		httpx.OptionalAuth(d.AuthResolver),
		httpx.RequireAdmin(),
		httpx.RateLimit(httpx.RateLimitConfig{
			Key:     "projects:mutate",
			Limit:   30,
			Window:  time.Minute,
			Limiter: d.Limiter,
		}),
	)
}

func ProjectsTogglePublish(deps Deps) http.Handler {
	d := deps.withDefaults()
	return httpx.Chain(
		http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			id, ok := parseIDParam(r)
			if !ok {
				httpx.WriteError(w, http.StatusBadRequest, "Invalid project ID")
				return
			}

			pool, err := d.GetDB(r.Context())
			if err != nil {
				httpx.WriteError(w, http.StatusInternalServerError, "Database unavailable")
				return
			}

			cfg := config.Load()
			updated, err := services.ToggleProjectPublish(r.Context(), pool, id, d.ProjectHooksFn(pool, cfg, d.HTTPClient))
			if err != nil {
				services.WriteError(w, err)
				return
			}
			httpx.WriteJSON(w, http.StatusOK, updated)
		}),
		httpx.Recover(),
		httpx.CORS(),
		httpx.OriginGuard(),
		httpx.OptionalAuth(d.AuthResolver),
		httpx.RequireAdmin(),
		httpx.RateLimit(httpx.RateLimitConfig{
			Key:     "projects:mutate",
			Limit:   30,
			Window:  time.Minute,
			Limiter: d.Limiter,
		}),
	)
}

func ProjectsDelete(deps Deps) http.Handler {
	d := deps.withDefaults()
	return httpx.Chain(
		http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			id, ok := parseIDParam(r)
			if !ok {
				httpx.WriteError(w, http.StatusBadRequest, "Invalid project ID")
				return
			}

			// Optional body { imageUrl? } accepted for backwards compatibility (DB image is authoritative).
			var optBody struct {
				ImageURL *string `json:"imageUrl,omitempty"`
			}
			if status, msg, ok := httpx.DecodeOptionalJSON(w, r, 16*1024, &optBody); !ok {
				httpx.WriteError(w, status, msg)
				return
			}

			pool, err := d.GetDB(r.Context())
			if err != nil {
				httpx.WriteError(w, http.StatusInternalServerError, "Database unavailable")
				return
			}

			cfg := config.Load()
			if err := services.DeleteProject(r.Context(), pool, id, d.ProjectHooksFn(pool, cfg, d.HTTPClient)); err != nil {
				services.WriteError(w, err)
				return
			}
			httpx.WriteJSON(w, http.StatusOK, map[string]bool{"success": true})
		}),
		httpx.Recover(),
		httpx.CORS(),
		httpx.OriginGuard(),
		httpx.OptionalAuth(d.AuthResolver),
		httpx.RequireAdmin(),
		httpx.RateLimit(httpx.RateLimitConfig{
			Key:     "projects:mutate",
			Limit:   30,
			Window:  time.Minute,
			Limiter: d.Limiter,
		}),
	)
}
