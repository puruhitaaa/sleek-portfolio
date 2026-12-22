package handlers

import (
	"net/http"
	"time"

	"github.com/puruhitaaa/sleek-portfolio/internal/httpx"
	"github.com/puruhitaaa/sleek-portfolio/internal/services"
)

type postMutationBody struct {
	Title   string `json:"title"`
	Content string `json:"content"`
}

func PostsList(deps Deps) http.Handler {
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

			res, err := services.ListPosts(r.Context(), pool, services.ListPostsInput{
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

func PostsGetByID(deps Deps) http.Handler {
	d := deps.withDefaults()
	return httpx.Chain(
		http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Cache-Control", "no-store")
			id, ok := parseIDParam(r)
			if !ok {
				httpx.WriteError(w, http.StatusBadRequest, "Invalid post ID")
				return
			}

			pool, err := d.GetDB(r.Context())
			if err != nil {
				httpx.WriteError(w, http.StatusInternalServerError, "Database unavailable")
				return
			}

			post, err := services.GetPostByID(r.Context(), pool, id, isAdminRequest(r))
			if err != nil {
				services.WriteError(w, err)
				return
			}
			httpx.WriteJSON(w, http.StatusOK, post)
		}),
		httpx.Recover(),
		httpx.CORS(),
		httpx.OptionalAuth(d.AuthResolver),
	)
}

func PostsCreate(deps Deps) http.Handler {
	d := deps.withDefaults()
	return httpx.Chain(
		http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			var body postMutationBody
			if status, msg, ok := httpx.DecodeJSON(w, r, 512*1024, &body); !ok {
				httpx.WriteError(w, status, msg)
				return
			}
			if !validateStringLen(body.Title, 1, 200) || !validateStringLen(body.Content, 1, 100_000) {
				httpx.WriteError(w, http.StatusBadRequest, "Invalid post payload")
				return
			}

			pool, err := d.GetDB(r.Context())
			if err != nil {
				httpx.WriteError(w, http.StatusInternalServerError, "Database unavailable")
				return
			}

			created, err := services.CreatePost(r.Context(), pool, body.Title, body.Content, true)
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
			Key:     "posts:mutate",
			Limit:   30,
			Window:  time.Minute,
			Limiter: d.Limiter,
		}),
	)
}

func PostsUpdate(deps Deps) http.Handler {
	d := deps.withDefaults()
	return httpx.Chain(
		http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			id, ok := parseIDParam(r)
			if !ok {
				httpx.WriteError(w, http.StatusBadRequest, "Invalid post ID")
				return
			}
			var body postMutationBody
			if status, msg, ok := httpx.DecodeJSON(w, r, 512*1024, &body); !ok {
				httpx.WriteError(w, status, msg)
				return
			}
			if !validateStringLen(body.Title, 1, 200) || !validateStringLen(body.Content, 1, 100_000) {
				httpx.WriteError(w, http.StatusBadRequest, "Invalid post payload")
				return
			}

			pool, err := d.GetDB(r.Context())
			if err != nil {
				httpx.WriteError(w, http.StatusInternalServerError, "Database unavailable")
				return
			}

			updated, err := services.UpdatePost(r.Context(), pool, id, body.Title, body.Content)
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
			Key:     "posts:mutate",
			Limit:   30,
			Window:  time.Minute,
			Limiter: d.Limiter,
		}),
	)
}

func PostsTogglePin(deps Deps) http.Handler {
	d := deps.withDefaults()
	return httpx.Chain(
		http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			id, ok := parseIDParam(r)
			if !ok {
				httpx.WriteError(w, http.StatusBadRequest, "Invalid post ID")
				return
			}

			pool, err := d.GetDB(r.Context())
			if err != nil {
				httpx.WriteError(w, http.StatusInternalServerError, "Database unavailable")
				return
			}

			updated, err := services.TogglePostPin(r.Context(), pool, id)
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
			Key:     "posts:mutate",
			Limit:   30,
			Window:  time.Minute,
			Limiter: d.Limiter,
		}),
	)
}

func PostsTogglePublish(deps Deps) http.Handler {
	d := deps.withDefaults()
	return httpx.Chain(
		http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			id, ok := parseIDParam(r)
			if !ok {
				httpx.WriteError(w, http.StatusBadRequest, "Invalid post ID")
				return
			}

			pool, err := d.GetDB(r.Context())
			if err != nil {
				httpx.WriteError(w, http.StatusInternalServerError, "Database unavailable")
				return
			}

			updated, err := services.TogglePostPublish(r.Context(), pool, id)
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
			Key:     "posts:mutate",
			Limit:   30,
			Window:  time.Minute,
			Limiter: d.Limiter,
		}),
	)
}

func PostsDelete(deps Deps) http.Handler {
	d := deps.withDefaults()
	return httpx.Chain(
		http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			id, ok := parseIDParam(r)
			if !ok {
				httpx.WriteError(w, http.StatusBadRequest, "Invalid post ID")
				return
			}

			pool, err := d.GetDB(r.Context())
			if err != nil {
				httpx.WriteError(w, http.StatusInternalServerError, "Database unavailable")
				return
			}

			if err := services.DeletePost(r.Context(), pool, id); err != nil {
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
			Key:     "posts:mutate",
			Limit:   30,
			Window:  time.Minute,
			Limiter: d.Limiter,
		}),
	)
}
