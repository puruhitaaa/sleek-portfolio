package route

import (
	"net/http"

	"github.com/puruhitaaa/sleek-portfolio/internal/handlers"
	"github.com/puruhitaaa/sleek-portfolio/internal/httpx"
)

const MaxDuration = 30

var patchHandler = handlers.ProjectsTogglePublish(handlers.DefaultDeps())

func PATCH(w http.ResponseWriter, r *http.Request) {
	patchHandler.ServeHTTP(w, r)
}

func OPTIONS(w http.ResponseWriter, r *http.Request) {
	httpx.HandleOptions(w, r, "OPTIONS, PATCH")
}
