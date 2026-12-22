package services

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/puruhitaaa/sleek-portfolio/internal/db"
	"github.com/puruhitaaa/sleek-portfolio/internal/security"
)

type PostRow struct {
	ID          string     `json:"id"`
	Title       string     `json:"title"`
	Content     string     `json:"content"`
	PublishedAt *time.Time `json:"publishedAt"`
	IsPinned    *bool      `json:"isPinned"`
	IsPublished *bool      `json:"isPublished"`
	CreatedAt   time.Time  `json:"createdAt"`
	UpdatedAt   time.Time  `json:"updatedAt"`
}

type ListPostsInput struct {
	Limit              int
	Cursor             string
	Sort               string
	IncludeUnpublished bool
}

type PostListResult struct {
	Items      []PostRow `json:"items"`
	NextCursor string    `json:"nextCursor,omitempty"`
}

func ListPosts(ctx context.Context, q db.Querier, input ListPostsInput) (PostListResult, error) {
	limit := input.Limit
	if limit < 1 {
		limit = 10
	}
	if limit > 100 {
		limit = 100
	}
	sort := input.Sort
	if sort != "oldest" {
		sort = "newest"
	}

	var conditions []string
	var args []any

	if !input.IncludeUnpublished {
		conditions = append(conditions, "is_published = true")
	}

	var cursor *db.PinnedCursor
	if input.Cursor != "" {
		cursorQuery := `SELECT id, "createdAt", COALESCE(is_pinned, false) FROM posts WHERE id = $1`
		if !input.IncludeUnpublished {
			cursorQuery += ` AND is_published = true`
		}
		cursorQuery += ` LIMIT 1`

		var c db.PinnedCursor
		err := q.QueryRow(ctx, cursorQuery, input.Cursor).Scan(&c.ID, &c.CreatedAt, &c.IsPinned)
		if err == nil {
			cursor = &c
		} else if !errors.Is(err, pgx.ErrNoRows) {
			return PostListResult{}, err
		}
	}

	pag := db.BuildPinnedPagination(sort, cursor, len(args)+1)
	if pag.WhereSQL != "" {
		conditions = append(conditions, pag.WhereSQL)
		args = append(args, pag.Args...)
	}

	whereClause := ""
	if len(conditions) > 0 {
		whereClause = "WHERE " + strings.Join(conditions, " AND ")
	}

	args = append(args, limit+1)
	query := `
		SELECT id, title, content, "publishedAt", is_pinned, is_published, "createdAt", "updatedAt"
		FROM posts
		` + whereClause + `
		ORDER BY ` + pag.OrderBy + `
		LIMIT $` + itoa(len(args))

	rows, err := q.Query(ctx, query, args...)
	if err != nil {
		return PostListResult{}, err
	}
	defer rows.Close()

	items := make([]PostRow, 0)
	for rows.Next() {
		var row PostRow
		if err := rows.Scan(
			&row.ID, &row.Title, &row.Content, &row.PublishedAt,
			&row.IsPinned, &row.IsPublished, &row.CreatedAt, &row.UpdatedAt,
		); err != nil {
			return PostListResult{}, err
		}
		items = append(items, row)
	}
	if err := rows.Err(); err != nil {
		return PostListResult{}, err
	}

	var nextCursor string
	if len(items) > limit {
		items = items[:limit]
		nextCursor = items[len(items)-1].ID
	}

	return PostListResult{Items: items, NextCursor: nextCursor}, nil
}

func GetPostByID(ctx context.Context, q db.Querier, id string, includeUnpublished bool) (PostRow, error) {
	const query = `
		SELECT id, title, content, "publishedAt", is_pinned, is_published, "createdAt", "updatedAt"
		FROM posts
		WHERE id = $1
		LIMIT 1
	`
	var row PostRow
	err := q.QueryRow(ctx, query, id).Scan(
		&row.ID, &row.Title, &row.Content, &row.PublishedAt,
		&row.IsPinned, &row.IsPublished, &row.CreatedAt, &row.UpdatedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return PostRow{}, NewError(ErrNotFound, "Post not found")
		}
		return PostRow{}, err
	}

	isPub := row.IsPublished != nil && *row.IsPublished
	if !isPub && !includeUnpublished {
		return PostRow{}, NewError(ErrNotFound, "Post not found")
	}

	return row, nil
}

func CreatePost(ctx context.Context, q db.Querier, title, content string, isPublished bool) (PostRow, error) {
	sanitized := security.SanitizePostHTML(content)
	if strings.TrimSpace(sanitized) == "" {
		return PostRow{}, NewError(ErrBadRequest, "Content cannot be empty")
	}

	now := time.Now().UTC()
	var publishedAt *time.Time
	if isPublished {
		publishedAt = &now
	}

	const query = `
		INSERT INTO posts (id, title, content, "publishedAt", is_pinned, is_published, "createdAt", "updatedAt")
		VALUES ($1, $2, $3, $4, false, $5, $6, $7)
		RETURNING id, title, content, "publishedAt", is_pinned, is_published, "createdAt", "updatedAt"
	`
	var row PostRow
	err := q.QueryRow(ctx, query, db.NewID(), title, sanitized, publishedAt, isPublished, now, now).Scan(
		&row.ID, &row.Title, &row.Content, &row.PublishedAt,
		&row.IsPinned, &row.IsPublished, &row.CreatedAt, &row.UpdatedAt,
	)
	if err != nil {
		return PostRow{}, NewError(ErrUpstream, "Failed to create post")
	}
	return row, nil
}

func UpdatePost(ctx context.Context, q db.Querier, id, title, content string) (PostRow, error) {
	sanitized := security.SanitizePostHTML(content)
	if strings.TrimSpace(sanitized) == "" {
		return PostRow{}, NewError(ErrBadRequest, "Content cannot be empty")
	}

	const query = `
		UPDATE posts
		SET title = $1, content = $2, "updatedAt" = $3
		WHERE id = $4
		RETURNING id, title, content, "publishedAt", is_pinned, is_published, "createdAt", "updatedAt"
	`
	var row PostRow
	err := q.QueryRow(ctx, query, title, sanitized, time.Now().UTC(), id).Scan(
		&row.ID, &row.Title, &row.Content, &row.PublishedAt,
		&row.IsPinned, &row.IsPublished, &row.CreatedAt, &row.UpdatedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return PostRow{}, NewError(ErrNotFound, "Post not found")
		}
		return PostRow{}, err
	}
	return row, nil
}

func TogglePostPin(ctx context.Context, q db.Querier, id string) (PostRow, error) {
	const query = `
		UPDATE posts
		SET is_pinned = NOT COALESCE(is_pinned, false), "updatedAt" = $1
		WHERE id = $2
		RETURNING id, title, content, "publishedAt", is_pinned, is_published, "createdAt", "updatedAt"
	`
	var row PostRow
	err := q.QueryRow(ctx, query, time.Now().UTC(), id).Scan(
		&row.ID, &row.Title, &row.Content, &row.PublishedAt,
		&row.IsPinned, &row.IsPublished, &row.CreatedAt, &row.UpdatedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return PostRow{}, NewError(ErrNotFound, "Post not found")
		}
		return PostRow{}, err
	}
	return row, nil
}

func TogglePostPublish(ctx context.Context, q db.Querier, id string) (PostRow, error) {
	now := time.Now().UTC()
	const query = `
		UPDATE posts
		SET
			is_published = NOT COALESCE(is_published, false),
			"publishedAt" = CASE
				WHEN NOT COALESCE(is_published, false) AND "publishedAt" IS NULL THEN $1
				ELSE "publishedAt"
			END,
			"updatedAt" = $1
		WHERE id = $2
		RETURNING id, title, content, "publishedAt", is_pinned, is_published, "createdAt", "updatedAt"
	`
	var row PostRow
	err := q.QueryRow(ctx, query, now, id).Scan(
		&row.ID, &row.Title, &row.Content, &row.PublishedAt,
		&row.IsPinned, &row.IsPublished, &row.CreatedAt, &row.UpdatedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return PostRow{}, NewError(ErrNotFound, "Post not found")
		}
		return PostRow{}, err
	}
	return row, nil
}

func DeletePost(ctx context.Context, q db.Querier, id string) error {
	var deletedID string
	err := q.QueryRow(ctx, `DELETE FROM posts WHERE id = $1 RETURNING id`, id).Scan(&deletedID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return NewError(ErrNotFound, "Post not found")
		}
		return err
	}
	return nil
}
