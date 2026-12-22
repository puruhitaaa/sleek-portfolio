package route

import (
	"net/http"

	"github.com/puruhitaaa/sleek-portfolio/internal/handlers"
	"github.com/puruhitaaa/sleek-portfolio/internal/httpx"
)

const MaxDuration = 30

var (
	getHandler    = handlers.PostsGetByID(handlers.DefaultDeps())
	putHandler    = handlers.PostsUpdate(handlers.DefaultDeps())
	deleteHandler = handlers.PostsDelete(handlers.DefaultDeps())
)

func GET(w http.ResponseWriter, r *http.Request) {
	getHandler.ServeHTTP(w, r)
}

func PUT(w http.ResponseWriter, r *http.Request) {
	putHandler.ServeHTTP(w, r)
}

func DELETE(w http.ResponseWriter, r *http.Request) {
	deleteHandler.ServeHTTP(w, r)
}

func OPTIONS(w http.ResponseWriter, r *http.Request) {
	httpx.HandleOptions(w, r, "DELETE, GET, HEAD, OPTIONS, PUT")
}
