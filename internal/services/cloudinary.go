package services

import (
	"context"
	"crypto/sha1"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/puruhitaaa/sleek-portfolio/internal/config"
	"github.com/puruhitaaa/sleek-portfolio/internal/security"
)

const (
	DefaultCloudinaryTimeout = 15 * time.Second
	ProjectCleanupTimeout    = 5 * time.Second
)

type UploadedImageResult struct {
	SecureURL string `json:"secure_url"`
	PublicID  string `json:"public_id"`
}

type cloudinaryUploadResponse struct {
	SecureURL string `json:"secure_url"`
	PublicID  string `json:"public_id"`
}

type cloudinaryDeleteResponse struct {
	Result string `json:"result"`
}

func sha1Hex(input string) string {
	sum := sha1.Sum([]byte(input))
	return hex.EncodeToString(sum[:])
}

func UploadCloudinaryImage(
	ctx context.Context,
	cfg config.Env,
	client *http.Client,
	image string,
	folder string,
	maxBytes int,
	timeout time.Duration,
) (UploadedImageResult, error) {
	if !security.IsAllowedCloudinaryFolder(folder) {
		return UploadedImageResult{}, NewError(ErrBadRequest, "Invalid image folder")
	}
	if maxBytes <= 0 {
		maxBytes = security.MaxImageUploadBytes
	}
	v := security.ValidateBase64Image(image, maxBytes)
	if !v.Valid {
		return UploadedImageResult{}, NewError(ErrBadRequest, v.Error)
	}

	if cfg.CloudinaryCloudName == "" || cfg.CloudinaryAPIKey == "" || cfg.CloudinaryAPISecret == "" {
		return UploadedImageResult{}, NewError(ErrUpstream, "Cloudinary is not configured")
	}

	timestamp := strconv.FormatInt(time.Now().Unix(), 10)
	// Alphabetical parameter order: folder, timestamp.
	sigString := fmt.Sprintf("folder=%s&timestamp=%s%s", folder, timestamp, cfg.CloudinaryAPISecret)
	signature := sha1Hex(sigString)

	form := url.Values{}
	form.Set("file", image)
	form.Set("folder", folder)
	form.Set("api_key", cfg.CloudinaryAPIKey)
	form.Set("timestamp", timestamp)
	form.Set("signature", signature)

	if timeout <= 0 {
		timeout = DefaultCloudinaryTimeout
	}
	reqCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	endpoint := fmt.Sprintf("https://api.cloudinary.com/v1_1/%s/image/upload", url.PathEscape(cfg.CloudinaryCloudName))
	req, err := http.NewRequestWithContext(reqCtx, http.MethodPost, endpoint, strings.NewReader(form.Encode()))
	if err != nil {
		return UploadedImageResult{}, NewError(ErrUpstream, "Failed to upload image to Cloudinary")
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")

	if client == nil {
		client = http.DefaultClient
	}
	resp, err := client.Do(req)
	if err != nil {
		log.Printf("[cloudinary] upload request error: %v", err)
		return UploadedImageResult{}, NewError(ErrUpstream, "Failed to upload image to Cloudinary")
	}
	defer resp.Body.Close()

	var data cloudinaryUploadResponse
	if err := json.NewDecoder(resp.Body).Decode(&data); err != nil {
		log.Printf("[cloudinary] upload decode error: %v", err)
		return UploadedImageResult{}, NewError(ErrUpstream, "Failed to upload image")
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 || data.SecureURL == "" || data.PublicID == "" {
		log.Printf("[cloudinary] upload failed with status %d", resp.StatusCode)
		return UploadedImageResult{}, NewError(ErrUpstream, "Failed to upload image")
	}

	return UploadedImageResult{
		SecureURL: data.SecureURL,
		PublicID:  data.PublicID,
	}, nil
}

func DeleteCloudinaryImage(
	ctx context.Context,
	cfg config.Env,
	client *http.Client,
	publicID string,
	timeout time.Duration,
) error {
	if !security.IsValidCloudinaryPublicID(publicID) {
		return NewError(ErrBadRequest, "Invalid image publicId")
	}
	if cfg.CloudinaryCloudName == "" || cfg.CloudinaryAPIKey == "" || cfg.CloudinaryAPISecret == "" {
		return NewError(ErrUpstream, "Cloudinary is not configured")
	}

	timestamp := strconv.FormatInt(time.Now().Unix(), 10)
	sigString := fmt.Sprintf("public_id=%s&timestamp=%s%s", publicID, timestamp, cfg.CloudinaryAPISecret)
	signature := sha1Hex(sigString)

	form := url.Values{}
	form.Set("public_id", publicID)
	form.Set("signature", signature)
	form.Set("api_key", cfg.CloudinaryAPIKey)
	form.Set("timestamp", timestamp)

	if timeout <= 0 {
		timeout = DefaultCloudinaryTimeout
	}
	reqCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	endpoint := fmt.Sprintf("https://api.cloudinary.com/v1_1/%s/image/destroy", url.PathEscape(cfg.CloudinaryCloudName))
	req, err := http.NewRequestWithContext(reqCtx, http.MethodPost, endpoint, strings.NewReader(form.Encode()))
	if err != nil {
		return NewError(ErrUpstream, "Failed to delete image from Cloudinary")
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")

	if client == nil {
		client = http.DefaultClient
	}
	resp, err := client.Do(req)
	if err != nil {
		log.Printf("[cloudinary] delete request error: %v", err)
		return NewError(ErrUpstream, "Failed to delete image from Cloudinary")
	}
	defer resp.Body.Close()

	var data cloudinaryDeleteResponse
	if err := json.NewDecoder(resp.Body).Decode(&data); err != nil {
		log.Printf("[cloudinary] delete decode error: %v", err)
		return NewError(ErrUpstream, "Failed to delete image")
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 || data.Result != "ok" {
		log.Printf("[cloudinary] delete failed: status=%d result=%q", resp.StatusCode, data.Result)
		return NewError(ErrUpstream, "Failed to delete image")
	}

	return nil
}

func CleanupProjectCloudinaryImage(
	ctx context.Context,
	cfg config.Env,
	client *http.Client,
	projectID string,
	imageURL string,
) {
	imageID := security.ExtractCloudinaryPublicID(imageURL, "projects")
	if imageID == "" {
		return
	}
	if err := DeleteCloudinaryImage(ctx, cfg, client, imageID, ProjectCleanupTimeout); err != nil {
		log.Printf("[cloudinary] cleanup failed after deleting project %s: %v", projectID, err)
	}
}
