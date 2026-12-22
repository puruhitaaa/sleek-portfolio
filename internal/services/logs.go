package services

import (
	"context"
	"errors"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/puruhitaaa/sleek-portfolio/internal/db"
)

func itoa(n int) string {
	return strconv.Itoa(n)
}

type LogRow struct {
	ID          string    `json:"id"`
	Title       string    `json:"title"`
	Content     string    `json:"content"`
	Category    string    `json:"category"`
	IsPublished *bool     `json:"isPublished"`
	CreatedAt   time.Time `json:"createdAt"`
	UpdatedAt   time.Time `json:"updatedAt"`
}

type ListLogsInput struct {
	Limit              int
	Cursor             string
	Category           string
	Status             string // "published" | "all"
	Sort               string // "newest" | "oldest"
	IncludeUnpublished bool
}

type LogListResult struct {
	Items      []LogRow `json:"items"`
	NextCursor string   `json:"nextCursor,omitempty"`
}

func ListLogs(ctx context.Context, q db.Querier, input ListLogsInput) (LogListResult, error) {
	limit := input.Limit
	if limit < 1 {
		limit = 6
	}
	if limit > 100 {
		limit = 100
	}

	sort := input.Sort
	if sort != "oldest" {
		sort = "newest"
	}

	effectiveStatus := "published"
	if input.IncludeUnpublished && input.Status == "all" {
		effectiveStatus = "all"
	}

	var conditions []string
	var args []any

	if input.Category != "" && input.Category != "all" {
		args = append(args, input.Category)
		conditions = append(conditions, "category = $"+itoa(len(args)))
	}

	if effectiveStatus == "published" {
		conditions = append(conditions, "is_published = true")
	}

	orderBy := `"createdAt" DESC, id DESC`
	if sort == "oldest" {
		orderBy = `"createdAt" ASC, id ASC`
	}

	if input.Cursor != "" {
		cursorQuery := `SELECT id, "createdAt" FROM logs WHERE id = $1`
		if !input.IncludeUnpublished {
			cursorQuery += ` AND is_published = true`
		}
		cursorQuery += ` LIMIT 1`

		var cID string
		var cCreatedAt time.Time
		err := q.QueryRow(ctx, cursorQuery, input.Cursor).Scan(&cID, &cCreatedAt)
		if err == nil {
			var cursorSQL string
			var cursorArgs []any
			orderBy, cursorSQL, cursorArgs = db.BuildCreatedAtCursor("", sort, cCreatedAt, cID, len(args)+1)
			conditions = append(conditions, cursorSQL)
			args = append(args, cursorArgs...)
		} else if !errors.Is(err, pgx.ErrNoRows) {
			return LogListResult{}, err
		}
	}

	whereClause := ""
	if len(conditions) > 0 {
		whereClause = "WHERE " + strings.Join(conditions, " AND ")
	}

	args = append(args, limit+1)
	query := `
		SELECT id, title, content, category, is_published, "createdAt", "updatedAt"
		FROM logs
		` + whereClause + `
		ORDER BY ` + orderBy + `
		LIMIT $` + itoa(len(args))

	rows, err := q.Query(ctx, query, args...)
	if err != nil {
		return LogListResult{}, err
	}
	defer rows.Close()

	items := make([]LogRow, 0)
	for rows.Next() {
		var row LogRow
		if err := rows.Scan(
			&row.ID, &row.Title, &row.Content, &row.Category,
			&row.IsPublished, &row.CreatedAt, &row.UpdatedAt,
		); err != nil {
			return LogListResult{}, err
		}
		items = append(items, row)
	}
	if err := rows.Err(); err != nil {
		return LogListResult{}, err
	}

	var nextCursor string
	if len(items) > limit {
		items = items[:limit]
		nextCursor = items[len(items)-1].ID
	}

	return LogListResult{Items: items, NextCursor: nextCursor}, nil
}

func CreateLog(ctx context.Context, q db.Querier, title, content, category string, isPublished bool) (LogRow, error) {
	now := time.Now().UTC()
	const query = `
		INSERT INTO logs (id, title, content, category, is_published, "createdAt", "updatedAt")
		VALUES ($1, $2, $3, $4, $5, $6, $7)
		RETURNING id, title, content, category, is_published, "createdAt", "updatedAt"
	`
	var row LogRow
	err := q.QueryRow(ctx, query, db.NewID(), title, content, category, isPublished, now, now).Scan(
		&row.ID, &row.Title, &row.Content, &row.Category,
		&row.IsPublished, &row.CreatedAt, &row.UpdatedAt,
	)
	if err != nil {
		return LogRow{}, NewError(ErrUpstream, "Failed to create log")
	}
	return row, nil
}

func UpdateLog(ctx context.Context, q db.Querier, id, title, content, category string) (LogRow, error) {
	const query = `
		UPDATE logs
		SET title = $1, content = $2, category = $3, "updatedAt" = $4
		WHERE id = $5
		RETURNING id, title, content, category, is_published, "createdAt", "updatedAt"
	`
	var row LogRow
	err := q.QueryRow(ctx, query, title, content, category, time.Now().UTC(), id).Scan(
		&row.ID, &row.Title, &row.Content, &row.Category,
		&row.IsPublished, &row.CreatedAt, &row.UpdatedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return LogRow{}, NewError(ErrNotFound, "Log not found")
		}
		return LogRow{}, err
	}
	return row, nil
}

func ToggleLogPublish(ctx context.Context, q db.Querier, id string) (LogRow, error) {
	const query = `
		UPDATE logs
		SET is_published = NOT COALESCE(is_published, false), "updatedAt" = $1
		WHERE id = $2
		RETURNING id, title, content, category, is_published, "createdAt", "updatedAt"
	`
	var row LogRow
	err := q.QueryRow(ctx, query, time.Now().UTC(), id).Scan(
		&row.ID, &row.Title, &row.Content, &row.Category,
		&row.IsPublished, &row.CreatedAt, &row.UpdatedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return LogRow{}, NewError(ErrNotFound, "Log not found")
		}
		return LogRow{}, err
	}
	return row, nil
}

func DeleteLog(ctx context.Context, q db.Querier, id string) error {
	var deletedID string
	err := q.QueryRow(ctx, `DELETE FROM logs WHERE id = $1 RETURNING id`, id).Scan(&deletedID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return NewError(ErrNotFound, "Log not found")
		}
		return err
	}
	return nil
}
