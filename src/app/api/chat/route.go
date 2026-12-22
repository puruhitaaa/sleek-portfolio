package route

import (
	"net/http"

	"github.com/puruhitaaa/sleek-portfolio/internal/httpx"
	"github.com/puruhitaaa/sleek-portfolio/internal/services/chat"
)

const MaxDuration = 30

var postHandler = chat.NewHandler(chat.DefaultHandlerDeps())

func POST(w http.ResponseWriter, r *http.Request) {
	postHandler.ServeHTTP(w, r)
}

func OPTIONS(w http.ResponseWriter, r *http.Request) {
	httpx.HandleOptions(w, r, "OPTIONS, POST")
}
