package ratelimit

import (
	"sync"
	"time"
)

const MaxMemoryKeys = 10_000

type Options struct {
	Limit  int
	Window time.Duration
}

type Result struct {
	Success   bool
	Limit     int
	Remaining int
	Reset     time.Time
}

type keyEntry struct {
	timestamps []time.Time
	order      uint64
}

// SlidingWindowLimiter is a thread-safe, bounded in-memory sliding-window limiter
// matching src/lib/ratelimit.ts (MAX_MEMORY_KEYS = 10_000 with oldest-key eviction).
type SlidingWindowLimiter struct {
	mu      sync.Mutex
	store   map[string]*keyEntry
	seq     uint64
	nowFunc func() time.Time
}

func NewSlidingWindowLimiter() *SlidingWindowLimiter {
	return &SlidingWindowLimiter{
		store:   make(map[string]*keyEntry),
		nowFunc: time.Now,
	}
}

var DefaultLimiter = NewSlidingWindowLimiter()

func (l *SlidingWindowLimiter) Check(key string, opts Options) Result {
	l.mu.Lock()
	defer l.mu.Unlock()

	now := l.nowFunc()
	cutoff := now.Add(-opts.Window)

	if len(l.store) >= MaxMemoryKeys {
		l.pruneLocked(cutoff)
	}

	entry, exists := l.store[key]
	var active []time.Time
	if exists {
		active = entry.timestamps[:0]
		for _, ts := range entry.timestamps {
			if ts.After(cutoff) {
				active = append(active, ts)
			}
		}
	}

	if len(active) >= opts.Limit {
		oldest := now
		if len(active) > 0 {
			oldest = active[0]
		}
		if !exists {
			l.seq++
			l.store[key] = &keyEntry{timestamps: active, order: l.seq}
		} else {
			entry.timestamps = active
		}
		return Result{
			Success:   false,
			Limit:     opts.Limit,
			Remaining: 0,
			Reset:     oldest.Add(opts.Window),
		}
	}

	active = append(active, now)
	if !exists {
		l.seq++
		l.store[key] = &keyEntry{timestamps: active, order: l.seq}
	} else {
		entry.timestamps = active
	}

	remaining := opts.Limit - len(active)
	if remaining < 0 {
		remaining = 0
	}

	return Result{
		Success:   true,
		Limit:     opts.Limit,
		Remaining: remaining,
		Reset:     now.Add(opts.Window),
	}
}

func (l *SlidingWindowLimiter) pruneLocked(cutoff time.Time) {
	for key, entry := range l.store {
		active := entry.timestamps[:0]
		for _, ts := range entry.timestamps {
			if ts.After(cutoff) {
				active = append(active, ts)
			}
		}
		if len(active) == 0 {
			delete(l.store, key)
		} else {
			entry.timestamps = active
		}
	}

	if len(l.store) >= MaxMemoryKeys {
		target := (MaxMemoryKeys * 8) / 10
		excess := len(l.store) - target
		// Evict oldest keys by insertion sequence.
		for removed := 0; removed < excess; removed++ {
			var oldestKey string
			var oldestOrder uint64
			first := true
			for k, v := range l.store {
				if first || v.order < oldestOrder {
					oldestKey = k
					oldestOrder = v.order
					first = false
				}
			}
			if first {
				break
			}
			delete(l.store, oldestKey)
		}
	}
}

func (l *SlidingWindowLimiter) Clear() {
	l.mu.Lock()
	defer l.mu.Unlock()
	clear(l.store)
	l.seq = 0
}
