package security

import (
	"fmt"
	"regexp"
	"strings"
)

var base64ImageRe = regexp.MustCompile(`(?i)^data:image/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$`)

type Base64ImageValidation struct {
	Valid      bool
	MimeType   string
	ByteLength int
	Error      string
}

func ValidateBase64Image(input string, maxBytes int) Base64ImageValidation {
	if maxBytes <= 0 {
		maxBytes = MaxImageUploadBytes
	}
	trimmed := strings.TrimSpace(input)
	match := base64ImageRe.FindStringSubmatch(trimmed)
	if match == nil {
		return Base64ImageValidation{
			Valid: false,
			Error: "Image must be a base64-encoded PNG, JPEG, WEBP, or GIF data URL",
		}
	}

	subtype := strings.ToLower(match[1])
	payload := match[2]
	if len(payload) == 0 || len(payload)%4 != 0 {
		return Base64ImageValidation{
			Valid: false,
			Error: "Malformed base64 image encoding",
		}
	}

	padding := 0
	if strings.HasSuffix(payload, "==") {
		padding = 2
	} else if strings.HasSuffix(payload, "=") {
		padding = 1
	}
	byteLength := (len(payload)/4)*3 - padding
	if byteLength <= 0 || byteLength > maxBytes {
		return Base64ImageValidation{
			Valid: false,
			Error: fmt.Sprintf("Image exceeds maximum allowed size of %dMB", maxBytes/(1024*1024)),
		}
	}

	if subtype == "jpg" {
		subtype = "jpeg"
	}
	return Base64ImageValidation{
		Valid:      true,
		MimeType:   "image/" + subtype,
		ByteLength: byteLength,
	}
}
