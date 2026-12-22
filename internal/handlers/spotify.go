package handlers

import (
	"net/http"
	"time"

	"github.com/puruhitaaa/sleek-portfolio/internal/config"
	"github.com/puruhitaaa/sleek-portfolio/internal/httpx"
)

func SpotifyNowPlaying(deps Deps) http.Handler {
	d := deps.withDefaults()
	return httpx.Chain(
		http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			cfg := config.Load()
			payload, err := d.ListenBrainz.GetNowPlaying(r.Context(), cfg)
			if err != nil {
				httpx.WriteError(w, http.StatusBadGateway, "Unable to fetch now-playing track")
				return
			}
			httpx.WriteJSON(w, http.StatusOK, payload)
		}),
		httpx.Recover(),
		httpx.CORS(),
		httpx.OptionalAuth(d.AuthResolver),
		httpx.RateLimit(httpx.RateLimitConfig{
			Key:     "spotify:now-playing",
			Limit:   30,
			Window:  time.Minute,
			Limiter: d.Limiter,
		}),
	)
}
