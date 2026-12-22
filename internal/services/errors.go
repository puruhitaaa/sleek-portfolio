package services

import (
	"errors"
	"net/http"

	"github.com/puruhitaaa/sleek-portfolio/internal/httpx"
)

type ErrorCode string

const (
	ErrBadRequest         ErrorCode = "BAD_REQUEST"
	ErrForbidden          ErrorCode = "FORBIDDEN"
	ErrNotFound           ErrorCode = "NOT_FOUND"
	ErrConflict           ErrorCode = "CONFLICT"
	ErrUpstream           ErrorCode = "UPSTREAM_ERROR"
	ErrServiceUnavailable ErrorCode = "SERVICE_UNAVAILABLE"
)

type ServiceError struct {
	Code    ErrorCode
	Message string
}

func (e *ServiceError) Error() string {
	return e.Message
}

func NewError(code ErrorCode, message string) error {
	return &ServiceError{Code: code, Message: message}
}

func HTTPStatusForError(err error) (int, string) {
	var se *ServiceError
	if errors.As(err, &se) {
		switch se.Code {
		case ErrBadRequest:
			return http.StatusBadRequest, se.Message
		case ErrForbidden:
			return http.StatusForbidden, se.Message
		case ErrNotFound:
			return http.StatusNotFound, se.Message
		case ErrConflict:
			return http.StatusConflict, se.Message
		case ErrServiceUnavailable:
			return http.StatusServiceUnavailable, se.Message
		default:
			return http.StatusInternalServerError, se.Message
		}
	}
	return http.StatusInternalServerError, "Internal server error"
}

func WriteError(w http.ResponseWriter, err error) {
	status, msg := HTTPStatusForError(err)
	httpx.WriteError(w, status, msg)
}
