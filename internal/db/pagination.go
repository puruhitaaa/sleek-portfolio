package db

import (
	"fmt"
	"strings"
	"time"
)

type PinnedCursor struct {
	ID        string
	CreatedAt time.Time
	IsPinned  bool
}

type PinnedPagination struct {
	OrderBy  string
	WhereSQL string
	Args     []any
}

// BuildPinnedPagination builds the ORDER BY and keyset cursor filter for
// pinned-first pagination, normalizing nullable is_pinned via COALESCE so
// PostgreSQL DESC ordering never places NULL rows ahead of pinned items.
func BuildPinnedPagination(sort string, cursor *PinnedCursor, startArgIdx int) PinnedPagination {
	orderBy := `COALESCE(is_pinned, false) DESC, "createdAt" DESC, id DESC`
	op := "<"
	if sort == "oldest" {
		orderBy = `COALESCE(is_pinned, false) DESC, "createdAt" ASC, id ASC`
		op = ">"
	}

	if cursor == nil {
		return PinnedPagination{OrderBy: orderBy}
	}

	dateArg := startArgIdx
	idArg := startArgIdx + 1
	dateCond := fmt.Sprintf(
		`("createdAt" %s $%d OR ("createdAt" = $%d AND id %s $%d))`,
		op, dateArg, dateArg, op, idArg,
	)

	var whereSQL string
	if cursor.IsPinned {
		whereSQL = fmt.Sprintf(
			`((COALESCE(is_pinned, false) = true AND %s) OR COALESCE(is_pinned, false) = false)`,
			dateCond,
		)
	} else {
		whereSQL = fmt.Sprintf(
			`(COALESCE(is_pinned, false) = false AND %s)`,
			dateCond,
		)
	}

	return PinnedPagination{
		OrderBy:  orderBy,
		WhereSQL: whereSQL,
		Args:     []any{cursor.CreatedAt, cursor.ID},
	}
}

// BuildCreatedAtCursor builds a keyset cursor filter for tables ordered by ("createdAt", id).
func BuildCreatedAtCursor(tableAlias, sort string, createdAt time.Time, id string, startArgIdx int) (orderBy, whereSQL string, args []any) {
	colPrefix := ""
	if tableAlias != "" {
		colPrefix = tableAlias + "."
	}

	op := "<"
	orderBy = fmt.Sprintf(`%s"createdAt" DESC, %sid DESC`, colPrefix, colPrefix)
	if sort == "oldest" {
		op = ">"
		orderBy = fmt.Sprintf(`%s"createdAt" ASC, %sid ASC`, colPrefix, colPrefix)
	}

	whereSQL = fmt.Sprintf(
		`(%s"createdAt" %s $%d OR (%s"createdAt" = $%d AND %sid %s $%d))`,
		colPrefix, op, startArgIdx, colPrefix, startArgIdx, colPrefix, op, startArgIdx+1,
	)
	return orderBy, whereSQL, []any{createdAt, id}
}

// EscapeLikePattern escapes LIKE/ILIKE metacharacters so search terms match literally.
func EscapeLikePattern(raw string) string {
	r := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)
	return r.Replace(raw)
}
