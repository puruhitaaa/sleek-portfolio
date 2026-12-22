package route

import (
	"net/http"

	"github.com/puruhitaaa/sleek-portfolio/internal/handlers"
	"github.com/puruhitaaa/sleek-portfolio/internal/httpx"
)

const MaxDuration = 30

var (
	getHandler  = handlers.GuestbookList(handlers.DefaultDeps())
	postHandler = handlers.GuestbookCreate(handlers.DefaultDeps())
)

func GET(w http.ResponseWriter, r *http.Request) {
	getHandler.ServeHTTP(w, r)
}

func POST(w http.ResponseWriter, r *http.Request) {
	postHandler.ServeHTTP(w, r)
}

func OPTIONS(w http.ResponseWriter, r *http.Request) {
	httpx.HandleOptions(w, r, "GET, HEAD, OPTIONS, POST")
}
