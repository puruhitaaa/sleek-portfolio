package chat

import (
	"context"
	"log"
	"math"
	"sync"
	"time"

	"github.com/puruhitaaa/sleek-portfolio/internal/db"
)

const (
	minuteWindow    = time.Minute
	dayWindow       = 24 * time.Hour
	maxBlockedKeys  = 5_000
	cleanupInterval = time.Hour
	cleanupTimeout  = 500 * time.Millisecond
)

type RateLimitLimits struct {
	EndpointIpRPM int
	EndpointIpRPD int
	IpRPM         int
	IpRPD         int
	GlobalRPM     int
	GlobalRPD     int
}

type RateLimitDecision struct {
	Allowed           bool
	RetryAfterSeconds int
	Scope             string
}

type blockedEntry struct {
	expiresAt time.Time
	order     uint64
}

type RateLimitState struct {
	mu            sync.Mutex
	blockedUntil  map[string]*blockedEntry
	blockedSeq    uint64
	activeByIP    map[string]int
	activeGlobal  int
	lastCleanupAt time.Time
}

func NewRateLimitState() *RateLimitState {
	return &RateLimitState{
		blockedUntil: make(map[string]*blockedEntry),
		activeByIP:   make(map[string]int),
	}
}

var DefaultRateLimitState = NewRateLimitState()

func (s *RateLimitState) Reset() {
	s.mu.Lock()
	defer s.mu.Unlock()
	clear(s.blockedUntil)
	clear(s.activeByIP)
	s.blockedSeq = 0
	s.activeGlobal = 0
	s.lastCleanupAt = time.Time{}
}

func (s *RateLimitState) MarkBlocked(key string, resetAt, now time.Time) {
	if !resetAt.After(now) {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	if len(s.blockedUntil) >= maxBlockedKeys {
		s.pruneBlockedLocked(now)
	}
	s.blockedSeq++
	s.blockedUntil[key] = &blockedEntry{expiresAt: resetAt, order: s.blockedSeq}
}

func (s *RateLimitState) pruneBlockedLocked(now time.Time) {
	for k, v := range s.blockedUntil {
		if !v.expiresAt.After(now) {
			delete(s.blockedUntil, k)
		}
	}
	if len(s.blockedUntil) >= maxBlockedKeys {
		target := (maxBlockedKeys * 8) / 10
		excess := len(s.blockedUntil) - target
		for i := 0; i < excess; i++ {
			var oldestKey string
			var oldestOrder uint64
			first := true
			for k, v := range s.blockedUntil {
				if first || v.order < oldestOrder {
					oldestKey = k
					oldestOrder = v.order
					first = false
				}
			}
			if first {
				break
			}
			delete(s.blockedUntil, oldestKey)
		}
	}
}

func (s *RateLimitState) GetBlockedRetryAfterSeconds(keys []string, now time.Time) (int, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()

	var maxRemaining time.Duration
	for _, key := range keys {
		entry, ok := s.blockedUntil[key]
		if !ok {
			continue
		}
		if !entry.expiresAt.After(now) {
			delete(s.blockedUntil, key)
			continue
		}
		rem := entry.expiresAt.Sub(now)
		if rem > maxRemaining {
			maxRemaining = rem
		}
	}
	if maxRemaining <= 0 {
		return 0, false
	}
	secs := int(math.Ceil(maxRemaining.Seconds()))
	if secs < 1 {
		secs = 1
	}
	return secs, true
}

func BuildEndpointBucketKeys(ipHash string) []string {
	return []string{"chat:ep:rpm:" + ipHash, "chat:ep:rpd:" + ipHash}
}

func BuildLlmBucketKeys(ipHash string) []string {
	return []string{
		"chat:llm:rpm:" + ipHash,
		"chat:llm:rpd:" + ipHash,
		"chat:llm:global:rpm",
		"chat:llm:global:rpd",
	}
}

func (s *RateLimitState) TryAcquireConcurrencySlot(ipHash string) (func(), bool) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if s.activeByIP[ipHash] >= MaxConcurrentPerIP || s.activeGlobal >= MaxConcurrentGlobal {
		return nil, false
	}
	s.activeByIP[ipHash]++
	s.activeGlobal++

	var once sync.Once
	return func() {
		once.Do(func() {
			s.mu.Lock()
			defer s.mu.Unlock()
			if s.activeGlobal > 0 {
				s.activeGlobal--
			}
			next := s.activeByIP[ipHash] - 1
			if next <= 0 {
				delete(s.activeByIP, ipHash)
			} else {
				s.activeByIP[ipHash] = next
			}
		})
	}, true
}

// MaybeCleanupExpired deletes expired chat_rate_limits rows at most once per hour
// using a short bounded inline context (Go routes have no post-response waitUntil guarantee).
func (s *RateLimitState) MaybeCleanupExpired(ctx context.Context, q db.Querier, now time.Time) {
	s.mu.Lock()
	if !s.lastCleanupAt.IsZero() && now.Sub(s.lastCleanupAt) < cleanupInterval {
		s.mu.Unlock()
		return
	}
	s.lastCleanupAt = now
	s.mu.Unlock()

	if q == nil {
		return
	}
	cleanCtx, cancel := context.WithTimeout(ctx, cleanupTimeout)
	defer cancel()

	cutoff := now.Add(-dayWindow)
	if _, err := q.Exec(cleanCtx, `DELETE FROM chat_rate_limits WHERE reset_at < $1`, cutoff); err != nil {
		log.Printf("[chat-ratelimit] cleanup failed: %v", err)
	}
}

func (s *RateLimitState) consumeBucket(
	ctx context.Context,
	q db.Querier,
	key string,
	limit int,
	window time.Duration,
	now time.Time,
) (allowed bool, resetAt time.Time, err error) {
	nextReset := now.Add(window).UTC()
	const query = `
		INSERT INTO chat_rate_limits (key, count, reset_at, updated_at)
		VALUES ($1, 1, $2, $3)
		ON CONFLICT (key) DO UPDATE SET
			count = CASE WHEN chat_rate_limits.reset_at <= NOW() THEN 1 ELSE chat_rate_limits.count + 1 END,
			reset_at = CASE WHEN chat_rate_limits.reset_at <= NOW() THEN EXCLUDED.reset_at ELSE chat_rate_limits.reset_at END,
			updated_at = NOW()
		RETURNING count, reset_at
	`

	var count int
	if err := q.QueryRow(ctx, query, key, nextReset, now.UTC()).Scan(&count, &resetAt); err != nil {
		return false, time.Time{}, err
	}

	allowed = count <= limit
	if !allowed {
		s.MarkBlocked(key, resetAt, now)
	}
	return allowed, resetAt, nil
}

func toRetryAfterSeconds(resetAt, now time.Time) int {
	secs := int(math.Ceil(resetAt.Sub(now).Seconds()))
	if secs < 1 {
		return 1
	}
	return secs
}

func (s *RateLimitState) CheckEndpointRateLimit(
	ctx context.Context,
	q db.Querier,
	ipHash string,
	isUnknownInProd bool,
	limits RateLimitLimits,
	now time.Time,
) (RateLimitDecision, error) {
	rpmLimit := limits.EndpointIpRPM
	rpdLimit := limits.EndpointIpRPD
	if isUnknownInProd {
		if rpmLimit > UnknownProdEndpointRPM {
			rpmLimit = UnknownProdEndpointRPM
		}
		if rpdLimit > UnknownProdEndpointRPD {
			rpdLimit = UnknownProdEndpointRPD
		}
	}

	keys := BuildEndpointBucketKeys(ipHash)
	allowed, resetAt, err := s.consumeBucket(ctx, q, keys[0], rpmLimit, minuteWindow, now)
	if err != nil {
		return RateLimitDecision{}, err
	}
	if !allowed {
		return RateLimitDecision{
			Allowed:           false,
			RetryAfterSeconds: toRetryAfterSeconds(resetAt, now),
			Scope:             "endpoint_rpm",
		}, nil
	}

	allowed, resetAt, err = s.consumeBucket(ctx, q, keys[1], rpdLimit, dayWindow, now)
	if err != nil {
		return RateLimitDecision{}, err
	}
	if !allowed {
		return RateLimitDecision{
			Allowed:           false,
			RetryAfterSeconds: toRetryAfterSeconds(resetAt, now),
			Scope:             "endpoint_rpd",
		}, nil
	}

	return RateLimitDecision{Allowed: true}, nil
}

func (s *RateLimitState) CheckLlmRateLimit(
	ctx context.Context,
	q db.Querier,
	ipHash string,
	limits RateLimitLimits,
	now time.Time,
) (RateLimitDecision, error) {
	keys := BuildLlmBucketKeys(ipHash)
	checks := []struct {
		key    string
		limit  int
		window time.Duration
		scope  string
	}{
		{keys[0], limits.IpRPM, minuteWindow, "ip_rpm"},
		{keys[1], limits.IpRPD, dayWindow, "ip_rpd"},
		{keys[2], limits.GlobalRPM, minuteWindow, "global_rpm"},
		{keys[3], limits.GlobalRPD, dayWindow, "global_rpd"},
	}

	for _, c := range checks {
		allowed, resetAt, err := s.consumeBucket(ctx, q, c.key, c.limit, c.window, now)
		if err != nil {
			return RateLimitDecision{}, err
		}
		if !allowed {
			return RateLimitDecision{
				Allowed:           false,
				RetryAfterSeconds: toRetryAfterSeconds(resetAt, now),
				Scope:             c.scope,
			}, nil
		}
	}

	return RateLimitDecision{Allowed: true}, nil
}
