package services

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/puruhitaaa/sleek-portfolio/internal/config"
)

func TestListenBrainzResolvers(t *testing.T) {
	meta := ListenBrainzTrackMetadata{
		ArtistName: "Daft Punk",
		TrackName:  "Instant Crush",
		MbidMapping: &ListenBrainzMbidMapping{
			RecordingMBID:  "11111111-1111-1111-1111-111111111111",
			CaaReleaseMBID: "22222222-2222-2222-2222-222222222222",
			CaaID:          123456,
		},
		AdditionalInfo: &ListenBrainzAdditionalInfo{
			OriginURL: "javascript:alert(1)",
			SpotifyID: "https://open.spotify.com/track/abc",
		},
	}

	if got := ResolveCoverArtURL(meta, nil); got != "https://coverartarchive.org/release/22222222-2222-2222-2222-222222222222/123456-250.jpg" {
		t.Fatalf("unexpected cover art URL: %q", got)
	}
	if got := ResolveSongURL(meta, nil, "baiq"); got != "https://open.spotify.com/track/abc" {
		t.Fatalf("unexpected song URL (should skip unsafe origin_url and pick spotify_id): %q", got)
	}
}

func TestListenBrainzDegradesOnListensFailure(t *testing.T) {
	var playingNowCalls atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.Contains(r.URL.Path, "/playing-now"):
			playingNowCalls.Add(1)
			_ = json.NewEncoder(w).Encode(map[string]any{
				"payload": map[string]any{"listens": []any{}},
			})
		case strings.Contains(r.URL.Path, "/listens"):
			http.Error(w, "upstream stall", http.StatusGatewayTimeout)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	svc := NewListenBrainzService(srv.Client())
	svc.apiBase = srv.URL

	cfg := config.Env{ListenBrainzUsername: "baiq"}
	payload, err := svc.GetNowPlaying(context.Background(), cfg)
	if err != nil {
		t.Fatalf("expected graceful degradation on /listens failure, got err=%v", err)
	}
	if payload.IsPlaying || payload.SongName != "" {
		t.Fatalf("expected empty degraded payload, got %+v", payload)
	}
	if playingNowCalls.Load() != 1 {
		t.Fatalf("expected 1 playing-now call, got %d", playingNowCalls.Load())
	}

	// Second call within degraded TTL should hit cache.
	_, err = svc.GetNowPlaying(context.Background(), cfg)
	if err != nil {
		t.Fatalf("cached degraded call failed: %v", err)
	}
	if playingNowCalls.Load() != 1 {
		t.Fatalf("expected cached response without re-fetching, got %d calls", playingNowCalls.Load())
	}
}

func TestCloudinaryValidationAndSigning(t *testing.T) {
	if err := DeleteCloudinaryImage(context.Background(), config.Env{}, nil, "../escape", 0); err == nil {
		t.Fatal("path traversal publicId must fail")
	}
	_, err := UploadCloudinaryImage(context.Background(), config.Env{}, nil, "data:image/png;base64,AAAA", "invalid-folder", 0, 0)
	if err == nil {
		t.Fatal("invalid folder must fail")
	}
}
