package route

import (
	"net/http"

	"github.com/puruhitaaa/sleek-portfolio/internal/router"
)

const MaxDuration = 30

var handler = router.New(router.DefaultDeps())

func GET(w http.ResponseWriter, r *http.Request) {
	handler.ServeHTTP(w, r)
}

func POST(w http.ResponseWriter, r *http.Request) {
	handler.ServeHTTP(w, r)
}

func PUT(w http.ResponseWriter, r *http.Request) {
	handler.ServeHTTP(w, r)
}

func PATCH(w http.ResponseWriter, r *http.Request) {
	handler.ServeHTTP(w, r)
}

func DELETE(w http.ResponseWriter, r *http.Request) {
	handler.ServeHTTP(w, r)
}

func HEAD(w http.ResponseWriter, r *http.Request) {
	handler.ServeHTTP(w, r)
}

func OPTIONS(w http.ResponseWriter, r *http.Request) {
	handler.ServeHTTP(w, r)
}
