package services

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"time"

	"golang.org/x/sync/singleflight"

	"github.com/puruhitaaa/sleek-portfolio/internal/config"
	"github.com/puruhitaaa/sleek-portfolio/internal/security"
)

const (
	listenBrainzAPIBase   = "https://api.listenbrainz.org"
	coverArtArchiveBase   = "https://coverartarchive.org"
	listenBrainzUserAgent = "sleek-portfolio/1.0 (+https://baiqueee.vercel.app)"

	nowPlayingCacheTTL       = 15 * time.Second
	nowPlayingDegradedTTL    = 5 * time.Second
	lookupCacheTTL           = time.Hour
	maxLookupCacheEntries    = 100
	listenBrainzFetchTimeout = 10 * time.Second
	lookupTimeout            = 3500 * time.Millisecond
)

var uuidRe = regexp.MustCompile(`(?i)^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

type NowPlayingPayload struct {
	IsPlaying  bool   `json:"isPlaying"`
	SongName   string `json:"songName,omitempty"`
	ArtistName string `json:"artistName,omitempty"`
	SongURL    string `json:"songURL,omitempty"`
	ImageURL   string `json:"imageURL,omitempty"`
}

type ListenBrainzMbidMapping struct {
	RecordingMBID  string   `json:"recording_mbid,omitempty"`
	ReleaseMBID    string   `json:"release_mbid,omitempty"`
	CaaID          int64    `json:"caa_id,omitempty"`
	CaaReleaseMBID string   `json:"caa_release_mbid,omitempty"`
	ArtistMBIDs    []string `json:"artist_mbids,omitempty"`
}

type ListenBrainzAdditionalInfo struct {
	OriginURL     string `json:"origin_url,omitempty"`
	SpotifyID     string `json:"spotify_id,omitempty"`
	RecordingMBID string `json:"recording_mbid,omitempty"`
	ReleaseMBID   string `json:"release_mbid,omitempty"`
}

type ListenBrainzTrackMetadata struct {
	ArtistName     string                      `json:"artist_name,omitempty"`
	TrackName      string                      `json:"track_name,omitempty"`
	ReleaseName    string                      `json:"release_name,omitempty"`
	MbidMapping    *ListenBrainzMbidMapping    `json:"mbid_mapping,omitempty"`
	AdditionalInfo *ListenBrainzAdditionalInfo `json:"additional_info,omitempty"`
}

type listenBrainzListen struct {
	ListenedAt    int64                      `json:"listened_at,omitempty"`
	PlayingNow    bool                       `json:"playing_now,omitempty"`
	TrackMetadata *ListenBrainzTrackMetadata `json:"track_metadata,omitempty"`
}

type listenBrainzListensResponse struct {
	Payload *struct {
		Count      int                  `json:"count,omitempty"`
		PlayingNow bool                 `json:"playing_now,omitempty"`
		Listens    []listenBrainzListen `json:"listens,omitempty"`
		UserID     string               `json:"user_id,omitempty"`
	} `json:"payload,omitempty"`
}

type ListenBrainzLookupResponse struct {
	CaaID          int64  `json:"caa_id,omitempty"`
	CaaReleaseMBID string `json:"caa_release_mbid,omitempty"`
	ReleaseMBID    string `json:"release_mbid,omitempty"`
	RecordingMBID  string `json:"recording_mbid,omitempty"`
}

type cachedNowPlaying struct {
	data      NowPlayingPayload
	expiresAt time.Time
}

type lookupCacheEntry struct {
	data      *ListenBrainzLookupResponse
	expiresAt time.Time
	order     uint64
}

type ListenBrainzService struct {
	mu          sync.Mutex
	cached      *cachedNowPlaying
	lookupCache map[string]*lookupCacheEntry
	lookupSeq   uint64
	flight      singleflight.Group
	client      *http.Client
	apiBase     string
	nowFunc     func() time.Time
}

func NewListenBrainzService(client *http.Client) *ListenBrainzService {
	if client == nil {
		client = http.DefaultClient
	}
	return &ListenBrainzService{
		lookupCache: make(map[string]*lookupCacheEntry),
		client:      client,
		apiBase:     listenBrainzAPIBase,
		nowFunc:     time.Now,
	}
}

var DefaultListenBrainz = NewListenBrainzService(nil)

func (s *ListenBrainzService) Reset(keepLookup bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.cached = nil
	if !keepLookup {
		clear(s.lookupCache)
		s.lookupSeq = 0
	}
}

func IsValidUUID(value string) bool {
	return uuidRe.MatchString(strings.TrimSpace(value))
}

func ResolveCoverArtURL(metadata ListenBrainzTrackMetadata, lookup *ListenBrainzLookupResponse) string {
	if metadata.MbidMapping != nil &&
		IsValidUUID(metadata.MbidMapping.CaaReleaseMBID) &&
		metadata.MbidMapping.CaaID > 0 {
		return fmt.Sprintf("%s/release/%s/%d-250.jpg",
			coverArtArchiveBase, strings.TrimSpace(metadata.MbidMapping.CaaReleaseMBID), metadata.MbidMapping.CaaID)
	}

	if lookup != nil && IsValidUUID(lookup.CaaReleaseMBID) && lookup.CaaID > 0 {
		return fmt.Sprintf("%s/release/%s/%d-250.jpg",
			coverArtArchiveBase, strings.TrimSpace(lookup.CaaReleaseMBID), lookup.CaaID)
	}

	var releaseCandidates []string
	if metadata.MbidMapping != nil {
		releaseCandidates = append(releaseCandidates, metadata.MbidMapping.ReleaseMBID)
	}
	if metadata.AdditionalInfo != nil {
		releaseCandidates = append(releaseCandidates, metadata.AdditionalInfo.ReleaseMBID)
	}
	if lookup != nil {
		releaseCandidates = append(releaseCandidates, lookup.ReleaseMBID)
	}
	for _, c := range releaseCandidates {
		if IsValidUUID(c) {
			return fmt.Sprintf("%s/release/%s/front-250", coverArtArchiveBase, strings.TrimSpace(c))
		}
	}
	return ""
}

func ResolveSongURL(metadata ListenBrainzTrackMetadata, lookup *ListenBrainzLookupResponse, username string) string {
	if metadata.AdditionalInfo != nil {
		if origin := strings.TrimSpace(metadata.AdditionalInfo.OriginURL); origin != "" && security.IsSafeHTTPURL(origin) {
			return origin
		}
		if spot := strings.TrimSpace(metadata.AdditionalInfo.SpotifyID); spot != "" && security.IsSafeHTTPURL(spot) {
			return spot
		}
	}

	var recCandidates []string
	if metadata.MbidMapping != nil {
		recCandidates = append(recCandidates, metadata.MbidMapping.RecordingMBID)
	}
	if metadata.AdditionalInfo != nil {
		recCandidates = append(recCandidates, metadata.AdditionalInfo.RecordingMBID)
	}
	if lookup != nil {
		recCandidates = append(recCandidates, lookup.RecordingMBID)
	}
	for _, c := range recCandidates {
		if IsValidUUID(c) {
			return fmt.Sprintf("https://musicbrainz.org/recording/%s", strings.TrimSpace(c))
		}
	}

	trimmedUser := strings.TrimSpace(username)
	if trimmedUser != "" {
		return fmt.Sprintf("https://listenbrainz.org/user/%s/", url.PathEscape(trimmedUser))
	}
	return ""
}

func (s *ListenBrainzService) GetNowPlaying(ctx context.Context, cfg config.Env) (NowPlayingPayload, error) {
	now := s.nowFunc()
	s.mu.Lock()
	if s.cached != nil && s.cached.expiresAt.After(now) {
		data := s.cached.data
		s.mu.Unlock()
		return data, nil
	}
	s.mu.Unlock()

	val, err, _ := s.flight.Do("now-playing", func() (any, error) {
		res, ttl, fetchErr := s.fetchNowPlaying(ctx, cfg)
		if fetchErr != nil {
			return nil, fetchErr
		}
		s.mu.Lock()
		s.cached = &cachedNowPlaying{
			data:      res,
			expiresAt: s.nowFunc().Add(ttl),
		}
		s.mu.Unlock()
		return res, nil
	})
	if err != nil {
		log.Printf("[listenbrainz] fetch failed: %v", err)
		s.mu.Lock()
		if s.cached != nil && (s.cached.data.SongName != "" || s.cached.data.ArtistName != "") {
			stale := s.cached.data
			s.mu.Unlock()
			return stale, nil
		}
		s.mu.Unlock()
		return NowPlayingPayload{}, err
	}

	return val.(NowPlayingPayload), nil
}

func (s *ListenBrainzService) fetchJSON(ctx context.Context, targetURL, token, label string, timeout time.Duration, dst any) error {
	reqCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, targetURL, nil)
	if err != nil {
		return err
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", listenBrainzUserAgent)
	if strings.TrimSpace(token) != "" {
		req.Header.Set("Authorization", "Token "+strings.TrimSpace(token))
	}

	resp, err := s.client.Do(req)
	if err != nil {
		if errors.Is(err, context.DeadlineExceeded) || reqCtx.Err() == context.DeadlineExceeded {
			return fmt.Errorf("ListenBrainz %s request timed out after %dms", label, timeout.Milliseconds())
		}
		return err
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		snippetBytes, _ := io.ReadAll(io.LimitReader(resp.Body, 200))
		snippet := strings.TrimSpace(string(snippetBytes))
		if snippet != "" {
			return fmt.Errorf("ListenBrainz %s API error: %d - %s", label, resp.StatusCode, snippet)
		}
		return fmt.Errorf("ListenBrainz %s API error: %d", label, resp.StatusCode)
	}

	return json.NewDecoder(resp.Body).Decode(dst)
}

func (s *ListenBrainzService) lookupMetadataFallback(
	ctx context.Context,
	token, artistName, trackName, releaseName string,
) *ListenBrainzLookupResponse {
	if strings.TrimSpace(token) == "" {
		return nil
	}

	cacheKey := strings.ToLower(strings.TrimSpace(artistName)) + "::" +
		strings.ToLower(strings.TrimSpace(trackName)) + "::" +
		strings.ToLower(strings.TrimSpace(releaseName))

	now := s.nowFunc()
	s.mu.Lock()
	if entry, ok := s.lookupCache[cacheKey]; ok && entry.expiresAt.After(now) {
		data := entry.data
		s.mu.Unlock()
		return data
	}
	s.mu.Unlock()

	params := url.Values{}
	params.Set("artist_name", artistName)
	params.Set("recording_name", trackName)
	params.Set("metadata", "true")
	if trimmedRelease := strings.TrimSpace(releaseName); trimmedRelease != "" {
		params.Set("release_name", trimmedRelease)
	}

	var data ListenBrainzLookupResponse
	lookupURL := fmt.Sprintf("%s/1/metadata/lookup/?%s", s.apiBase, params.Encode())
	if err := s.fetchJSON(ctx, lookupURL, token, "lookup", lookupTimeout, &data); err != nil {
		return nil
	}

	s.mu.Lock()
	if len(s.lookupCache) >= maxLookupCacheEntries {
		var oldestKey string
		var oldestOrder uint64
		first := true
		for k, v := range s.lookupCache {
			if first || v.order < oldestOrder {
				oldestKey = k
				oldestOrder = v.order
				first = false
			}
		}
		if !first {
			delete(s.lookupCache, oldestKey)
		}
	}
	s.lookupSeq++
	s.lookupCache[cacheKey] = &lookupCacheEntry{
		data:      &data,
		expiresAt: s.nowFunc().Add(lookupCacheTTL),
		order:     s.lookupSeq,
	}
	s.mu.Unlock()

	return &data
}

func hasDirectCoverArt(m ListenBrainzTrackMetadata) bool {
	return m.MbidMapping != nil && IsValidUUID(m.MbidMapping.CaaReleaseMBID) && m.MbidMapping.CaaID > 0
}

func (s *ListenBrainzService) fetchNowPlaying(ctx context.Context, cfg config.Env) (NowPlayingPayload, time.Duration, error) {
	username := strings.TrimSpace(cfg.ListenBrainzUsername)
	if username == "" {
		return NowPlayingPayload{}, 0, errors.New("ListenBrainz username is missing (LISTENBRAINZ_USERNAME)")
	}
	encodedUser := url.PathEscape(username)

	var playingNowResp listenBrainzListensResponse
	if err := s.fetchJSON(
		ctx,
		fmt.Sprintf("%s/1/user/%s/playing-now", s.apiBase, encodedUser),
		cfg.ListenBrainzToken,
		"playing-now",
		listenBrainzFetchTimeout,
		&playingNowResp,
	); err != nil {
		return NowPlayingPayload{}, 0, err
	}

	var listen *listenBrainzListen
	isPlaying := false
	if playingNowResp.Payload != nil && len(playingNowResp.Payload.Listens) > 0 {
		listen = &playingNowResp.Payload.Listens[0]
		isPlaying = true
	}

	if listen == nil {
		var listensResp listenBrainzListensResponse
		if err := s.fetchJSON(
			ctx,
			fmt.Sprintf("%s/1/user/%s/listens?count=1", s.apiBase, encodedUser),
			cfg.ListenBrainzToken,
			"listens",
			listenBrainzFetchTimeout,
			&listensResp,
		); err != nil {
			log.Printf("[listenbrainz] listens fallback failed: %v", err)
			s.mu.Lock()
			if s.cached != nil && (s.cached.data.SongName != "" || s.cached.data.ArtistName != "") {
				degraded := s.cached.data
				degraded.IsPlaying = false
				s.mu.Unlock()
				return degraded, nowPlayingDegradedTTL, nil
			}
			s.mu.Unlock()
			return NowPlayingPayload{IsPlaying: false}, nowPlayingDegradedTTL, nil
		}
		if listensResp.Payload != nil && len(listensResp.Payload.Listens) > 0 {
			listen = &listensResp.Payload.Listens[0]
		}
		isPlaying = false
	}

	if listen == nil || listen.TrackMetadata == nil {
		return NowPlayingPayload{IsPlaying: false}, nowPlayingCacheTTL, nil
	}

	meta := *listen.TrackMetadata
	songName := strings.TrimSpace(meta.TrackName)
	artistName := strings.TrimSpace(meta.ArtistName)

	var lookup *ListenBrainzLookupResponse
	if !hasDirectCoverArt(meta) && artistName != "" && songName != "" {
		lookup = s.lookupMetadataFallback(ctx, cfg.ListenBrainzToken, artistName, songName, meta.ReleaseName)
	}

	return NowPlayingPayload{
		IsPlaying:  isPlaying,
		SongName:   songName,
		ArtistName: artistName,
		SongURL:    ResolveSongURL(meta, lookup, username),
		ImageURL:   ResolveCoverArtURL(meta, lookup),
	}, nowPlayingCacheTTL, nil
}
