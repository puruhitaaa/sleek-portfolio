package services

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/puruhitaaa/sleek-portfolio/internal/db"
)

const profanityTimeout = 3 * time.Second

type CommentRow struct {
	ID        string    `json:"id"`
	UserID    string    `json:"userId"`
	Content   string    `json:"content"`
	CreatedAt time.Time `json:"createdAt"`
}

type CommentUser struct {
	ID    string  `json:"id"`
	Name  string  `json:"name"`
	Image *string `json:"image"`
}

type CommentWithUser struct {
	ID        string       `json:"id"`
	Content   string       `json:"content"`
	CreatedAt time.Time    `json:"createdAt"`
	User      *CommentUser `json:"user"`
}

type CommentListResult struct {
	Items      []CommentWithUser `json:"items"`
	NextCursor string            `json:"nextCursor,omitempty"`
}

type profanityResponse struct {
	IsProfanity bool `json:"isProfanity"`
}

func CheckProfanity(ctx context.Context, client *http.Client, content string) (isProfane bool, ok bool) {
	reqCtx, cancel := context.WithTimeout(ctx, profanityTimeout)
	defer cancel()

	body, err := json.Marshal(map[string]string{"message": content})
	if err != nil {
		return false, false
	}

	req, err := http.NewRequestWithContext(reqCtx, http.MethodPost, "https://vector.profanity.dev", bytes.NewReader(body))
	if err != nil {
		return false, false
	}
	req.Header.Set("Content-Type", "application/json")

	if client == nil {
		client = http.DefaultClient
	}
	resp, err := client.Do(req)
	if err != nil {
		log.Printf("[profanity] check failed: %v", err)
		return false, false
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return false, false
	}

	var parsed profanityResponse
	if err := json.NewDecoder(resp.Body).Decode(&parsed); err != nil {
		return false, false
	}
	return parsed.IsProfanity, true
}

func ListComments(ctx context.Context, q db.Querier, limit int, cursor string) (CommentListResult, error) {
	if limit < 1 {
		limit = 10
	}
	if limit > 100 {
		limit = 100
	}

	var args []any
	whereClause := ""
	orderBy := `c."createdAt" DESC, c.id DESC`

	if cursor != "" {
		var cID string
		var cCreatedAt time.Time
		err := q.QueryRow(ctx, `SELECT id, "createdAt" FROM comments WHERE id = $1 LIMIT 1`, cursor).Scan(&cID, &cCreatedAt)
		if err == nil {
			var whereSQL string
			orderBy, whereSQL, args = db.BuildCreatedAtCursor("c", "newest", cCreatedAt, cID, 1)
			whereClause = "WHERE " + whereSQL
		} else if !errors.Is(err, pgx.ErrNoRows) {
			return CommentListResult{}, err
		}
	}

	args = append(args, limit+1)
	limitPlaceholder := len(args)

	query := `
		SELECT c.id, c.content, c."createdAt", u.id, u.name, u.image
		FROM comments c
		LEFT JOIN "user" u ON c.user_id = u.id
		` + whereClause + `
		ORDER BY ` + orderBy + `
		LIMIT $` + itoa(limitPlaceholder)

	rows, err := q.Query(ctx, query, args...)
	if err != nil {
		return CommentListResult{}, err
	}
	defer rows.Close()

	items := make([]CommentWithUser, 0)
	for rows.Next() {
		var item CommentWithUser
		var uID, uName, uImage *string
		if err := rows.Scan(&item.ID, &item.Content, &item.CreatedAt, &uID, &uName, &uImage); err != nil {
			return CommentListResult{}, err
		}
		if uID != nil && uName != nil {
			item.User = &CommentUser{
				ID:    *uID,
				Name:  *uName,
				Image: uImage,
			}
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return CommentListResult{}, err
	}

	var nextCursor string
	if len(items) > limit {
		items = items[:limit]
		nextCursor = items[len(items)-1].ID
	}

	return CommentListResult{
		Items:      items,
		NextCursor: nextCursor,
	}, nil
}

func CreateComment(ctx context.Context, q db.Querier, client *http.Client, userID, content string) (CommentRow, error) {
	isProfane, ok := CheckProfanity(ctx, client, content)
	if !ok {
		return CommentRow{}, NewError(ErrServiceUnavailable, "Unable to verify message right now. Please try again.")
	}
	if isProfane {
		return CommentRow{}, NewError(ErrBadRequest, "Message contains profanity!")
	}

	const query = `
		INSERT INTO comments (id, user_id, content, "createdAt")
		VALUES ($1, $2, $3, $4)
		RETURNING id, user_id, content, "createdAt"
	`
	var row CommentRow
	err := q.QueryRow(ctx, query, db.NewID(), userID, content, time.Now().UTC()).Scan(
		&row.ID, &row.UserID, &row.Content, &row.CreatedAt,
	)
	if err != nil {
		return CommentRow{}, NewError(ErrUpstream, "Failed to create comment")
	}
	return row, nil
}

func UpdateComment(ctx context.Context, q db.Querier, client *http.Client, id, userID, content string) (CommentRow, error) {
	var existing CommentRow
	err := q.QueryRow(ctx, `SELECT id, user_id, content, "createdAt" FROM comments WHERE id = $1 LIMIT 1`, id).Scan(
		&existing.ID, &existing.UserID, &existing.Content, &existing.CreatedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return CommentRow{}, NewError(ErrNotFound, "Comment not found")
		}
		return CommentRow{}, err
	}

	if existing.UserID != userID {
		return CommentRow{}, NewError(ErrForbidden, "Forbidden: You are not the author of this comment")
	}

	isProfane, ok := CheckProfanity(ctx, client, content)
	if !ok {
		return CommentRow{}, NewError(ErrServiceUnavailable, "Unable to verify message right now. Please try again.")
	}
	if isProfane {
		return CommentRow{}, NewError(ErrBadRequest, "Message contains profanity!")
	}

	var updated CommentRow
	err = q.QueryRow(
		ctx,
		`UPDATE comments SET content = $1 WHERE id = $2 RETURNING id, user_id, content, "createdAt"`,
		content, id,
	).Scan(&updated.ID, &updated.UserID, &updated.Content, &updated.CreatedAt)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return CommentRow{}, NewError(ErrNotFound, "Comment not found")
		}
		return CommentRow{}, err
	}
	return updated, nil
}

func DeleteComment(ctx context.Context, q db.Querier, id, userID string, isAdmin bool) error {
	var existingUserID string
	err := q.QueryRow(ctx, `SELECT user_id FROM comments WHERE id = $1 LIMIT 1`, id).Scan(&existingUserID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return NewError(ErrNotFound, "Comment not found")
		}
		return err
	}

	if existingUserID != userID && !isAdmin {
		return NewError(ErrForbidden, "Forbidden: You are not authorized to delete this comment")
	}

	_, err = q.Exec(ctx, `DELETE FROM comments WHERE id = $1`, id)
	return err
}
