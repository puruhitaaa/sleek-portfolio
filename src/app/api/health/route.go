package route

import (
	"net/http"
	"runtime"

	"github.com/puruhitaaa/sleek-portfolio/internal/config"
	"github.com/puruhitaaa/sleek-portfolio/internal/httpx"
	"github.com/puruhitaaa/sleek-portfolio/internal/security"
)

const MaxDuration = 10

func GET(w http.ResponseWriter, r *http.Request) {
	httpx.Chain(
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
	).ServeHTTP(w, r)
}

func OPTIONS(w http.ResponseWriter, r *http.Request) {
	httpx.HandleOptions(w, r, "GET, HEAD, OPTIONS")
}
