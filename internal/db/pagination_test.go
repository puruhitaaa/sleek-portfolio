package db

import (
	"strings"
	"testing"
	"time"
)

func TestNewID(t *testing.T) {
	id1 := NewID()
	id2 := NewID()
	if len(id1) != 24 || len(id2) != 24 {
		t.Fatalf("expected 24-char CUID2 IDs, got %d and %d", len(id1), len(id2))
	}
	if id1 == id2 {
		t.Fatalf("expected unique CUID2 IDs, got identical %q", id1)
	}
}

func TestBuildPinnedPagination(t *testing.T) {
	ts := time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC)

	noCursorNewest := BuildPinnedPagination("newest", nil, 1)
	if !strings.Contains(noCursorNewest.OrderBy, `COALESCE(is_pinned, false) DESC, "createdAt" DESC, id DESC`) {
		t.Fatalf("unexpected newest order: %s", noCursorNewest.OrderBy)
	}
	if noCursorNewest.WhereSQL != "" || len(noCursorNewest.Args) != 0 {
		t.Fatalf("expected empty cursor condition without cursor")
	}

	noCursorOldest := BuildPinnedPagination("oldest", nil, 1)
	if !strings.Contains(noCursorOldest.OrderBy, `COALESCE(is_pinned, false) DESC, "createdAt" ASC, id ASC`) {
		t.Fatalf("unexpected oldest order: %s", noCursorOldest.OrderBy)
	}

	pinnedCursor := BuildPinnedPagination("newest", &PinnedCursor{
		ID:        "post_1",
		CreatedAt: ts,
		IsPinned:  true,
	}, 2)
	if !strings.Contains(pinnedCursor.WhereSQL, "COALESCE(is_pinned, false) = true") ||
		!strings.Contains(pinnedCursor.WhereSQL, "OR COALESCE(is_pinned, false) = false") {
		t.Fatalf("pinned cursor should transition to unpinned items: %s", pinnedCursor.WhereSQL)
	}
	if !strings.Contains(pinnedCursor.WhereSQL, "$2") || !strings.Contains(pinnedCursor.WhereSQL, "$3") {
		t.Fatalf("expected arg placeholders $2 and $3, got: %s", pinnedCursor.WhereSQL)
	}

	unpinnedCursor := BuildPinnedPagination("oldest", &PinnedCursor{
		ID:        "post_2",
		CreatedAt: ts,
		IsPinned:  false,
	}, 1)
	if strings.Contains(unpinnedCursor.WhereSQL, "OR COALESCE(is_pinned, false) = false") {
		t.Fatalf("unpinned cursor must only include unpinned items: %s", unpinnedCursor.WhereSQL)
	}
	if !strings.Contains(unpinnedCursor.WhereSQL, `"createdAt" > $1`) {
		t.Fatalf("oldest cursor must use > comparison: %s", unpinnedCursor.WhereSQL)
	}
}

func TestEscapeLikePattern(t *testing.T) {
	got := EscapeLikePattern(`100%_test\path`)
	want := `100\%\_test\\path`
	if got != want {
		t.Fatalf("EscapeLikePattern = %q, want %q", got, want)
	}
}
