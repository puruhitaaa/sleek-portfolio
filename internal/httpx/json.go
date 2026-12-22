package httpx

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
)

const DefaultMaxBodyBytes = 1 << 20 // 1 MiB

func WriteJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func WriteError(w http.ResponseWriter, status int, message string) {
	WriteJSON(w, status, map[string]string{"message": message})
}

// DecodeJSON reads a JSON request body capped by maxBytes.
// Returns status 413 if the body exceeds maxBytes, or 400 on malformed JSON.
func DecodeJSON(w http.ResponseWriter, r *http.Request, maxBytes int64, dst any) (int, string, bool) {
	if maxBytes <= 0 {
		maxBytes = DefaultMaxBodyBytes
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxBytes)
	dec := json.NewDecoder(r.Body)
	if err := dec.Decode(dst); err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			return http.StatusRequestEntityTooLarge, "Request payload too large.", false
		}
		return http.StatusBadRequest, "Invalid JSON request body", false
	}
	return 0, "", true
}

// DecodeOptionalJSON decodes JSON if a non-empty body is present; EOF is treated as empty.
func DecodeOptionalJSON(w http.ResponseWriter, r *http.Request, maxBytes int64, dst any) (int, string, bool) {
	if r.Body == nil {
		return 0, "", true
	}
	if maxBytes <= 0 {
		maxBytes = DefaultMaxBodyBytes
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxBytes)
	dec := json.NewDecoder(r.Body)
	if err := dec.Decode(dst); err != nil {
		if errors.Is(err, io.EOF) {
			return 0, "", true
		}
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			return http.StatusRequestEntityTooLarge, "Request payload too large.", false
		}
		return http.StatusBadRequest, "Invalid JSON request body", false
	}
	return 0, "", true
}
