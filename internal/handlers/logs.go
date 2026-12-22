package handlers

import (
	"net/http"
	"time"

	"github.com/puruhitaaa/sleek-portfolio/internal/httpx"
	"github.com/puruhitaaa/sleek-portfolio/internal/services"
)

type logMutationBody struct {
	Title    string `json:"title"`
	Content  string `json:"content"`
	Category string `json:"category"`
}

func LogsList(deps Deps) http.Handler {
	d := deps.withDefaults()
	return httpx.Chain(
		http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Cache-Control", "no-store")
			q := r.URL.Query()

			limit, ok := parseLimitParam(q.Get("limit"), 6, 1, 100)
			if !ok {
				httpx.WriteError(w, http.StatusBadRequest, "Invalid limit parameter")
				return
			}
			cursor := q.Get("cursor")
			if cursor != "" && !validateStringLen(cursor, 1, 64) {
				httpx.WriteError(w, http.StatusBadRequest, "Invalid cursor parameter")
				return
			}
			category := q.Get("category")
			if category != "" && !validateStringLen(category, 1, 50) {
				httpx.WriteError(w, http.StatusBadRequest, "Invalid category parameter")
				return
			}
			published := q.Get("published")
			if published == "" {
				published = "published"
			}
			if published != "all" && published != "published" {
				httpx.WriteError(w, http.StatusBadRequest, "Invalid published parameter")
				return
			}
			sort, ok := parseSortParam(q.Get("sort"))
			if !ok {
				httpx.WriteError(w, http.StatusBadRequest, "Invalid sort parameter")
				return
			}

			canViewUnpublished := isAdminRequest(r)
			status := "published"
			if canViewUnpublished && published == "all" {
				status = "all"
			}

			pool, err := d.GetDB(r.Context())
			if err != nil {
				httpx.WriteError(w, http.StatusInternalServerError, "Database unavailable")
				return
			}

			res, err := services.ListLogs(r.Context(), pool, services.ListLogsInput{
				Limit:              limit,
				Cursor:             cursor,
				Category:           category,
				Status:             status,
				Sort:               sort,
				IncludeUnpublished: canViewUnpublished,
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

func LogsCreate(deps Deps) http.Handler {
	d := deps.withDefaults()
	return httpx.Chain(
		http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			var body logMutationBody
			if status, msg, ok := httpx.DecodeJSON(w, r, 128*1024, &body); !ok {
				httpx.WriteError(w, status, msg)
				return
			}
			if !validateStringLen(body.Title, 1, 200) ||
				!validateStringLen(body.Content, 1, 10_000) ||
				!validateStringLen(body.Category, 1, 50) {
				httpx.WriteError(w, http.StatusBadRequest, "Invalid log payload")
				return
			}

			pool, err := d.GetDB(r.Context())
			if err != nil {
				httpx.WriteError(w, http.StatusInternalServerError, "Database unavailable")
				return
			}

			created, err := services.CreateLog(r.Context(), pool, body.Title, body.Content, body.Category, true)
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
			Key:     "logs:mutate",
			Limit:   30,
			Window:  time.Minute,
			Limiter: d.Limiter,
		}),
	)
}

func LogsUpdate(deps Deps) http.Handler {
	d := deps.withDefaults()
	return httpx.Chain(
		http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			id, ok := parseIDParam(r)
			if !ok {
				httpx.WriteError(w, http.StatusBadRequest, "Invalid log ID")
				return
			}
			var body logMutationBody
			if status, msg, ok := httpx.DecodeJSON(w, r, 128*1024, &body); !ok {
				httpx.WriteError(w, status, msg)
				return
			}
			if !validateStringLen(body.Title, 1, 200) ||
				!validateStringLen(body.Content, 1, 10_000) ||
				!validateStringLen(body.Category, 1, 50) {
				httpx.WriteError(w, http.StatusBadRequest, "Invalid log payload")
				return
			}

			pool, err := d.GetDB(r.Context())
			if err != nil {
				httpx.WriteError(w, http.StatusInternalServerError, "Database unavailable")
				return
			}

			updated, err := services.UpdateLog(r.Context(), pool, id, body.Title, body.Content, body.Category)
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
			Key:     "logs:mutate",
			Limit:   30,
			Window:  time.Minute,
			Limiter: d.Limiter,
		}),
	)
}

func LogsTogglePublish(deps Deps) http.Handler {
	d := deps.withDefaults()
	return httpx.Chain(
		http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			id, ok := parseIDParam(r)
			if !ok {
				httpx.WriteError(w, http.StatusBadRequest, "Invalid log ID")
				return
			}

			pool, err := d.GetDB(r.Context())
			if err != nil {
				httpx.WriteError(w, http.StatusInternalServerError, "Database unavailable")
				return
			}

			updated, err := services.ToggleLogPublish(r.Context(), pool, id)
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
			Key:     "logs:mutate",
			Limit:   30,
			Window:  time.Minute,
			Limiter: d.Limiter,
		}),
	)
}

func LogsDelete(deps Deps) http.Handler {
	d := deps.withDefaults()
	return httpx.Chain(
		http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			id, ok := parseIDParam(r)
			if !ok {
				httpx.WriteError(w, http.StatusBadRequest, "Invalid log ID")
				return
			}

			pool, err := d.GetDB(r.Context())
			if err != nil {
				httpx.WriteError(w, http.StatusInternalServerError, "Database unavailable")
				return
			}

			if err := services.DeleteLog(r.Context(), pool, id); err != nil {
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
			Key:     "logs:mutate",
			Limit:   30,
			Window:  time.Minute,
			Limiter: d.Limiter,
		}),
	)
}
