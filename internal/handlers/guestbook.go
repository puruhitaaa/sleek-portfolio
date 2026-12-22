package handlers

import (
	"net/http"
	"time"

	"github.com/puruhitaaa/sleek-portfolio/internal/httpx"
	"github.com/puruhitaaa/sleek-portfolio/internal/services"
)

type guestbookContentBody struct {
	Content string `json:"content"`
}

func GuestbookList(deps Deps) http.Handler {
	d := deps.withDefaults()
	return httpx.Chain(
		http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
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

			pool, err := d.GetDB(r.Context())
			if err != nil {
				httpx.WriteError(w, http.StatusInternalServerError, "Database unavailable")
				return
			}

			res, err := services.ListComments(r.Context(), pool, limit, cursor)
			if err != nil {
				services.WriteError(w, err)
				return
			}
			httpx.WriteJSON(w, http.StatusOK, res)
		}),
		httpx.Recover(),
		httpx.CORS(),
	)
}

func GuestbookCreate(deps Deps) http.Handler {
	d := deps.withDefaults()
	return httpx.Chain(
		http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			var body guestbookContentBody
			if status, msg, ok := httpx.DecodeJSON(w, r, 64*1024, &body); !ok {
				httpx.WriteError(w, status, msg)
				return
			}
			if !validateStringLen(body.Content, 1, 1000) {
				httpx.WriteError(w, http.StatusBadRequest, "Content must be between 1 and 1000 characters")
				return
			}

			user := httpx.UserFromContext(r.Context())
			pool, err := d.GetDB(r.Context())
			if err != nil {
				httpx.WriteError(w, http.StatusInternalServerError, "Database unavailable")
				return
			}

			created, err := services.CreateComment(r.Context(), pool, d.HTTPClient, user.ID, body.Content)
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
		httpx.RequireAuth(),
		httpx.RateLimit(httpx.RateLimitConfig{
			Key:     "guestbook:create",
			Limit:   5,
			Window:  time.Minute,
			Limiter: d.Limiter,
		}),
	)
}

func GuestbookUpdate(deps Deps) http.Handler {
	d := deps.withDefaults()
	return httpx.Chain(
		http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			id, ok := parseIDParam(r)
			if !ok {
				httpx.WriteError(w, http.StatusBadRequest, "Invalid comment ID")
				return
			}

			var body guestbookContentBody
			if status, msg, ok := httpx.DecodeJSON(w, r, 64*1024, &body); !ok {
				httpx.WriteError(w, status, msg)
				return
			}
			if !validateStringLen(body.Content, 1, 1000) {
				httpx.WriteError(w, http.StatusBadRequest, "Content must be between 1 and 1000 characters")
				return
			}

			user := httpx.UserFromContext(r.Context())
			pool, err := d.GetDB(r.Context())
			if err != nil {
				httpx.WriteError(w, http.StatusInternalServerError, "Database unavailable")
				return
			}

			updated, err := services.UpdateComment(r.Context(), pool, d.HTTPClient, id, user.ID, body.Content)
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
		httpx.RequireAuth(),
		httpx.RateLimit(httpx.RateLimitConfig{
			Key:     "guestbook:update",
			Limit:   10,
			Window:  time.Minute,
			Limiter: d.Limiter,
		}),
	)
}

func GuestbookDelete(deps Deps) http.Handler {
	d := deps.withDefaults()
	return httpx.Chain(
		http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			id, ok := parseIDParam(r)
			if !ok {
				httpx.WriteError(w, http.StatusBadRequest, "Invalid comment ID")
				return
			}

			user := httpx.UserFromContext(r.Context())
			pool, err := d.GetDB(r.Context())
			if err != nil {
				httpx.WriteError(w, http.StatusInternalServerError, "Database unavailable")
				return
			}

			if err := services.DeleteComment(r.Context(), pool, id, user.ID, isAdminRequest(r)); err != nil {
				services.WriteError(w, err)
				return
			}
			httpx.WriteJSON(w, http.StatusOK, map[string]bool{"success": true})
		}),
		httpx.Recover(),
		httpx.CORS(),
		httpx.OriginGuard(),
		httpx.OptionalAuth(d.AuthResolver),
		httpx.RequireAuth(),
		httpx.RateLimit(httpx.RateLimitConfig{
			Key:     "guestbook:delete",
			Limit:   20,
			Window:  time.Minute,
			Limiter: d.Limiter,
		}),
	)
}
