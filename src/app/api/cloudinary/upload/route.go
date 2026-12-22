package route

import (
	"net/http"

	"github.com/puruhitaaa/sleek-portfolio/internal/handlers"
	"github.com/puruhitaaa/sleek-portfolio/internal/httpx"
)

const MaxDuration = 30

var postHandler = handlers.CloudinaryUpload(handlers.DefaultDeps())

func POST(w http.ResponseWriter, r *http.Request) {
	postHandler.ServeHTTP(w, r)
}

func OPTIONS(w http.ResponseWriter, r *http.Request) {
	httpx.HandleOptions(w, r, "OPTIONS, POST")
}
