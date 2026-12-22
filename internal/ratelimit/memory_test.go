package ratelimit

import (
	"testing"
	"time"
)

func TestSlidingWindowLimiter(t *testing.T) {
	lim := NewSlidingWindowLimiter()
	now := time.Date(2026, 12, 22, 0, 0, 0, 0, time.UTC)
	lim.nowFunc = func() time.Time { return now }

	opts := Options{Limit: 2, Window: time.Minute}
	r1 := lim.Check("k1", opts)
	r2 := lim.Check("k1", opts)
	r3 := lim.Check("k1", opts)

	if !r1.Success || r1.Remaining != 1 {
		t.Fatalf("unexpected r1: %+v", r1)
	}
	if !r2.Success || r2.Remaining != 0 {
		t.Fatalf("unexpected r2: %+v", r2)
	}
	if r3.Success || r3.Remaining != 0 {
		t.Fatalf("expected r3 blocked: %+v", r3)
	}

	// Advance past window.
	now = now.Add(61 * time.Second)
	r4 := lim.Check("k1", opts)
	if !r4.Success || r4.Remaining != 1 {
		t.Fatalf("expected r4 allowed after window expiry: %+v", r4)
	}
}
