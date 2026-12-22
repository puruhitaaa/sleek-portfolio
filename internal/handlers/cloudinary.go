package handlers

import (
	"net/http"
	"time"

	"github.com/puruhitaaa/sleek-portfolio/internal/config"
	"github.com/puruhitaaa/sleek-portfolio/internal/httpx"
	"github.com/puruhitaaa/sleek-portfolio/internal/security"
	"github.com/puruhitaaa/sleek-portfolio/internal/services"
)

const maxUploadRequestBytes = 8 * 1024 * 1024

func CloudinaryUpload(deps Deps) http.Handler {
	d := deps.withDefaults()
	return httpx.Chain(
		http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			var body struct {
				Image  string `json:"image"`
				Folder string `json:"folder"`
			}
			if status, msg, ok := httpx.DecodeJSON(w, r, maxUploadRequestBytes, &body); !ok {
				httpx.WriteError(w, status, msg)
				return
			}
			if len(body.Image) == 0 || len(body.Image) > 7_500_000 || !security.IsAllowedCloudinaryFolder(body.Folder) {
				httpx.WriteError(w, http.StatusBadRequest, "Invalid image upload payload")
				return
			}

			cfg := config.Load()
			res, err := services.UploadCloudinaryImage(
				r.Context(), cfg, d.HTTPClient, body.Image, body.Folder,
				security.MaxImageUploadBytes, services.DefaultCloudinaryTimeout,
			)
			if err != nil {
				services.WriteError(w, err)
				return
			}
			httpx.WriteJSON(w, http.StatusOK, res)
		}),
		httpx.Recover(),
		httpx.CORS(),
		httpx.OriginGuard(),
		httpx.OptionalAuth(d.AuthResolver),
		httpx.RequireAdmin(),
		httpx.RateLimit(httpx.RateLimitConfig{
			Key:     "cloudinary:upload",
			Limit:   20,
			Window:  time.Minute,
			Limiter: d.Limiter,
		}),
	)
}

func CloudinaryDelete(deps Deps) http.Handler {
	d := deps.withDefaults()
	return httpx.Chain(
		http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			var body struct {
				PublicID string `json:"publicId"`
			}
			if status, msg, ok := httpx.DecodeJSON(w, r, 16*1024, &body); !ok {
				httpx.WriteError(w, status, msg)
				return
			}
			if !validateStringLen(body.PublicID, 1, 200) {
				httpx.WriteError(w, http.StatusBadRequest, "Invalid image publicId")
				return
			}

			cfg := config.Load()
			if err := services.DeleteCloudinaryImage(
				r.Context(), cfg, d.HTTPClient, body.PublicID, services.DefaultCloudinaryTimeout,
			); err != nil {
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
			Key:     "cloudinary:delete",
			Limit:   30,
			Window:  time.Minute,
			Limiter: d.Limiter,
		}),
	)
}
