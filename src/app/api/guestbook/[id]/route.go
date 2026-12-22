package route

import (
	"net/http"

	"github.com/puruhitaaa/sleek-portfolio/internal/handlers"
	"github.com/puruhitaaa/sleek-portfolio/internal/httpx"
)

const MaxDuration = 30

var (
	putHandler    = handlers.GuestbookUpdate(handlers.DefaultDeps())
	deleteHandler = handlers.GuestbookDelete(handlers.DefaultDeps())
)

func PUT(w http.ResponseWriter, r *http.Request) {
	putHandler.ServeHTTP(w, r)
}

func DELETE(w http.ResponseWriter, r *http.Request) {
	deleteHandler.ServeHTTP(w, r)
}

func OPTIONS(w http.ResponseWriter, r *http.Request) {
	httpx.HandleOptions(w, r, "DELETE, OPTIONS, PUT")
}
