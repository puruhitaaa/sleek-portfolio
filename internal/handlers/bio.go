package handlers

import (
	"net/http"
	"time"

	"github.com/puruhitaaa/sleek-portfolio/internal/httpx"
	"github.com/puruhitaaa/sleek-portfolio/internal/services"
)

func BioGet(deps Deps) http.Handler {
	d := deps.withDefaults()
	return httpx.Chain(
		http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			pool, err := d.GetDB(r.Context())
			if err != nil {
				httpx.WriteError(w, http.StatusInternalServerError, "Database unavailable")
				return
			}
			bioRow, err := services.GetBio(r.Context(), pool)
			if err != nil {
				services.WriteError(w, err)
				return
			}
			httpx.WriteJSON(w, http.StatusOK, bioRow)
		}),
		httpx.Recover(),
		httpx.CORS(),
	)
}

func BioPut(deps Deps) http.Handler {
	d := deps.withDefaults()
	return httpx.Chain(
		http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			var body services.UpdateBioInput
			if status, msg, ok := httpx.DecodeJSON(w, r, httpx.DefaultMaxBodyBytes, &body); !ok {
				httpx.WriteError(w, status, msg)
				return
			}

			if body.Name != nil && !validateStringLen(*body.Name, 1, 100) {
				httpx.WriteError(w, http.StatusBadRequest, "Name must be between 1 and 100 characters")
				return
			}
			if body.Role != nil && !validateStringLen(*body.Role, 1, 150) {
				httpx.WriteError(w, http.StatusBadRequest, "Role must be between 1 and 150 characters")
				return
			}
			if body.Avatar != nil && !validateStringLen(*body.Avatar, 1, 500) {
				httpx.WriteError(w, http.StatusBadRequest, "Avatar must be between 1 and 500 characters")
				return
			}
			if body.Greeting != nil && !validateStringLen(*body.Greeting, 1, 150) {
				httpx.WriteError(w, http.StatusBadRequest, "Greeting must be between 1 and 150 characters")
				return
			}
			if body.Content != nil && !validateStringLen(*body.Content, 1, 20_000) {
				httpx.WriteError(w, http.StatusBadRequest, "Content must be between 1 and 20000 characters")
				return
			}

			pool, err := d.GetDB(r.Context())
			if err != nil {
				httpx.WriteError(w, http.StatusInternalServerError, "Database unavailable")
				return
			}

			updated, err := services.UpdateBio(r.Context(), pool, body)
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
			Key:     "bio:update",
			Limit:   20,
			Window:  time.Minute,
			Limiter: d.Limiter,
		}),
	)
}
