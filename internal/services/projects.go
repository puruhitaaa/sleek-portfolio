package services

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/puruhitaaa/sleek-portfolio/internal/config"
	"github.com/puruhitaaa/sleek-portfolio/internal/db"
	"github.com/puruhitaaa/sleek-portfolio/internal/security"
)

type ProjectRow struct {
	ID          string    `json:"id"`
	Name        string    `json:"name"`
	Image       string    `json:"image"`
	Description string    `json:"description"`
	WebsiteLink *string   `json:"websiteLink"`
	GithubLink  *string   `json:"githubLink"`
	YoutubeLink *string   `json:"youtubeLink"`
	IsPinned    *bool     `json:"isPinned"`
	IsPublished *bool     `json:"isPublished"`
	CreatedAt   time.Time `json:"createdAt"`
	UpdatedAt   time.Time `json:"updatedAt"`
}

type ListProjectsInput struct {
	Limit              int
	Cursor             string
	Sort               string
	IncludeUnpublished bool
}

type ProjectListResult struct {
	Items      []ProjectRow `json:"items"`
	NextCursor string       `json:"nextCursor,omitempty"`
}

type ProjectMutationInput struct {
	Name        string  `json:"name"`
	Description string  `json:"description"`
	Image       string  `json:"image"`
	ImageURL    *string `json:"imageUrl,omitempty"`
	WebsiteLink *string `json:"websiteLink"`
	GithubLink  *string `json:"githubLink"`
	YoutubeLink *string `json:"youtubeLink"`
}

type ProjectHooks struct {
	SyncProject  func(ctx context.Context, action string, project *ProjectRow, deleteID string)
	CleanupImage func(ctx context.Context, projectID, imageURL string)
}

func DefaultProjectHooks(pool db.DB, cfg config.Env, client *http.Client) ProjectHooks {
	return ProjectHooks{
		SyncProject: func(ctx context.Context, action string, project *ProjectRow, deleteID string) {
			SyncProjectWithOutbox(ctx, pool, cfg, client, action, project, deleteID)
		},
		CleanupImage: func(ctx context.Context, projectID, imageURL string) {
			CleanupProjectCloudinaryImage(ctx, cfg, client, projectID, imageURL)
		},
	}
}

func ValidateProjectURLs(input ProjectMutationInput) string {
	if !security.IsSafeHTTPURL(input.Image) {
		return "Image URL must use http or https protocol"
	}
	checks := []struct {
		label string
		val   *string
	}{
		{"Website link", input.WebsiteLink},
		{"GitHub link", input.GithubLink},
		{"YouTube link", input.YoutubeLink},
	}
	for _, c := range checks {
		if c.val != nil && !security.IsSafeHTTPURL(*c.val) {
			return c.label + " must use http or https protocol"
		}
	}
	return ""
}

func ListProjects(ctx context.Context, q db.Querier, input ListProjectsInput) (ProjectListResult, error) {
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
		cursorQuery := `SELECT id, "createdAt", COALESCE(is_pinned, false) FROM projects WHERE id = $1`
		if !input.IncludeUnpublished {
			cursorQuery += ` AND is_published = true`
		}
		cursorQuery += ` LIMIT 1`

		var c db.PinnedCursor
		err := q.QueryRow(ctx, cursorQuery, input.Cursor).Scan(&c.ID, &c.CreatedAt, &c.IsPinned)
		if err == nil {
			cursor = &c
		} else if !errors.Is(err, pgx.ErrNoRows) {
			return ProjectListResult{}, err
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
		SELECT id, name, image, description, website_link, github_link, youtube_link,
		       is_pinned, is_published, "createdAt", "updatedAt"
		FROM projects
		` + whereClause + `
		ORDER BY ` + pag.OrderBy + `
		LIMIT $` + itoa(len(args))

	rows, err := q.Query(ctx, query, args...)
	if err != nil {
		return ProjectListResult{}, err
	}
	defer rows.Close()

	items := make([]ProjectRow, 0)
	for rows.Next() {
		var row ProjectRow
		if err := rows.Scan(
			&row.ID, &row.Name, &row.Image, &row.Description,
			&row.WebsiteLink, &row.GithubLink, &row.YoutubeLink,
			&row.IsPinned, &row.IsPublished, &row.CreatedAt, &row.UpdatedAt,
		); err != nil {
			return ProjectListResult{}, err
		}
		items = append(items, row)
	}
	if err := rows.Err(); err != nil {
		return ProjectListResult{}, err
	}

	var nextCursor string
	if len(items) > limit {
		items = items[:limit]
		nextCursor = items[len(items)-1].ID
	}

	return ProjectListResult{Items: items, NextCursor: nextCursor}, nil
}

func CreateProject(ctx context.Context, q db.Querier, input ProjectMutationInput, isPublished bool, hooks ProjectHooks) (ProjectRow, error) {
	if msg := ValidateProjectURLs(input); msg != "" {
		return ProjectRow{}, NewError(ErrBadRequest, msg)
	}

	now := time.Now().UTC()
	const query = `
		INSERT INTO projects (
			id, name, image, description, website_link, github_link, youtube_link,
			is_pinned, is_published, "createdAt", "updatedAt"
		)
		VALUES ($1, $2, $3, $4, $5, $6, $7, false, $8, $9, $10)
		RETURNING id, name, image, description, website_link, github_link, youtube_link,
		          is_pinned, is_published, "createdAt", "updatedAt"
	`
	var row ProjectRow
	err := q.QueryRow(
		ctx, query,
		db.NewID(), input.Name, input.Image, input.Description,
		input.WebsiteLink, input.GithubLink, input.YoutubeLink,
		isPublished, now, now,
	).Scan(
		&row.ID, &row.Name, &row.Image, &row.Description,
		&row.WebsiteLink, &row.GithubLink, &row.YoutubeLink,
		&row.IsPinned, &row.IsPublished, &row.CreatedAt, &row.UpdatedAt,
	)
	if err != nil {
		return ProjectRow{}, NewError(ErrUpstream, "Failed to create project")
	}

	if hooks.SyncProject != nil {
		hooks.SyncProject(ctx, "upsert", &row, row.ID)
	}
	return row, nil
}

func UpdateProject(ctx context.Context, q db.Querier, id string, input ProjectMutationInput, hooks ProjectHooks) (ProjectRow, error) {
	if msg := ValidateProjectURLs(input); msg != "" {
		return ProjectRow{}, NewError(ErrBadRequest, msg)
	}

	const query = `
		UPDATE projects
		SET name = $1, description = $2, image = $3,
		    website_link = $4, github_link = $5, youtube_link = $6,
		    "updatedAt" = $7
		WHERE id = $8
		RETURNING id, name, image, description, website_link, github_link, youtube_link,
		          is_pinned, is_published, "createdAt", "updatedAt"
	`
	var row ProjectRow
	err := q.QueryRow(
		ctx, query,
		input.Name, input.Description, input.Image,
		input.WebsiteLink, input.GithubLink, input.YoutubeLink,
		time.Now().UTC(), id,
	).Scan(
		&row.ID, &row.Name, &row.Image, &row.Description,
		&row.WebsiteLink, &row.GithubLink, &row.YoutubeLink,
		&row.IsPinned, &row.IsPublished, &row.CreatedAt, &row.UpdatedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return ProjectRow{}, NewError(ErrNotFound, "Project not found")
		}
		return ProjectRow{}, err
	}

	if hooks.SyncProject != nil {
		hooks.SyncProject(ctx, "upsert", &row, row.ID)
	}
	return row, nil
}

func ToggleProjectPin(ctx context.Context, q db.Querier, id string, hooks ProjectHooks) (ProjectRow, error) {
	const query = `
		UPDATE projects
		SET is_pinned = NOT COALESCE(is_pinned, false), "updatedAt" = $1
		WHERE id = $2
		RETURNING id, name, image, description, website_link, github_link, youtube_link,
		          is_pinned, is_published, "createdAt", "updatedAt"
	`
	var row ProjectRow
	err := q.QueryRow(ctx, query, time.Now().UTC(), id).Scan(
		&row.ID, &row.Name, &row.Image, &row.Description,
		&row.WebsiteLink, &row.GithubLink, &row.YoutubeLink,
		&row.IsPinned, &row.IsPublished, &row.CreatedAt, &row.UpdatedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return ProjectRow{}, NewError(ErrNotFound, "Project not found")
		}
		return ProjectRow{}, err
	}

	if hooks.SyncProject != nil {
		hooks.SyncProject(ctx, "upsert", &row, row.ID)
	}
	return row, nil
}

func ToggleProjectPublish(ctx context.Context, q db.Querier, id string, hooks ProjectHooks) (ProjectRow, error) {
	const query = `
		UPDATE projects
		SET is_published = NOT COALESCE(is_published, false), "updatedAt" = $1
		WHERE id = $2
		RETURNING id, name, image, description, website_link, github_link, youtube_link,
		          is_pinned, is_published, "createdAt", "updatedAt"
	`
	var row ProjectRow
	err := q.QueryRow(ctx, query, time.Now().UTC(), id).Scan(
		&row.ID, &row.Name, &row.Image, &row.Description,
		&row.WebsiteLink, &row.GithubLink, &row.YoutubeLink,
		&row.IsPinned, &row.IsPublished, &row.CreatedAt, &row.UpdatedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return ProjectRow{}, NewError(ErrNotFound, "Project not found")
		}
		return ProjectRow{}, err
	}

	if hooks.SyncProject != nil {
		hooks.SyncProject(ctx, "upsert", &row, row.ID)
	}
	return row, nil
}

func DeleteProject(ctx context.Context, q db.Querier, id string, hooks ProjectHooks) error {
	var deletedImage string
	err := q.QueryRow(ctx, `DELETE FROM projects WHERE id = $1 RETURNING image`, id).Scan(&deletedImage)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return NewError(ErrNotFound, "Project not found")
		}
		return err
	}

	if hooks.SyncProject != nil {
		hooks.SyncProject(ctx, "delete", nil, id)
	}
	if hooks.CleanupImage != nil {
		hooks.CleanupImage(ctx, id, deletedImage)
	}
	return nil
}
