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

const (
	DefaultBioID       = "default"
	DefaultBioName     = "Baiq"
	DefaultBioRole     = "Student • Developer"
	DefaultBioAvatar   = "/assets/images/home-pic.webp"
	DefaultBioGreeting = "Hello ~"
)

var defaultBioParagraphs = []string{
	"I'm a 22-year-old developer from Indonesia building full-stack web apps and clean interfaces. Most of my learning happens by shipping side projects and trying out new tools.",
	"Outside of code, I spend a lot of time lifting at the gym and training for strength. Regular training keeps my routine steady both at and away from the desk.",
	"When I'm taking a break, I usually listen to phonk, rap, and melancholic tracks. I also build mobile experiments with React Native and play competitive matches in Marvel Rivals and CS2.",
}

func DefaultBioContent() string {
	var b strings.Builder
	for _, p := range defaultBioParagraphs {
		b.WriteString("<p>")
		b.WriteString(p)
		b.WriteString("</p>")
	}
	return security.SanitizeBioHTML(b.String())
}

type BioRow struct {
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	Role      string    `json:"role"`
	Avatar    string    `json:"avatar"`
	Greeting  string    `json:"greeting"`
	Content   string    `json:"content"`
	CreatedAt time.Time `json:"createdAt"`
	UpdatedAt time.Time `json:"updatedAt"`
}

type UpdateBioInput struct {
	Name     *string `json:"name,omitempty"`
	Role     *string `json:"role,omitempty"`
	Avatar   *string `json:"avatar,omitempty"`
	Greeting *string `json:"greeting,omitempty"`
	Content  *string `json:"content,omitempty"`
}

func GetBio(ctx context.Context, q db.Querier) (BioRow, error) {
	const query = `
		SELECT id, name, role, avatar, greeting, content, "createdAt", "updatedAt"
		FROM bio
		WHERE id = $1
		LIMIT 1
	`
	var row BioRow
	err := q.QueryRow(ctx, query, DefaultBioID).Scan(
		&row.ID,
		&row.Name,
		&row.Role,
		&row.Avatar,
		&row.Greeting,
		&row.Content,
		&row.CreatedAt,
		&row.UpdatedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			now := time.Now().UTC()
			return BioRow{
				ID:        DefaultBioID,
				Name:      DefaultBioName,
				Role:      DefaultBioRole,
				Avatar:    DefaultBioAvatar,
				Greeting:  DefaultBioGreeting,
				Content:   DefaultBioContent(),
				CreatedAt: now,
				UpdatedAt: now,
			}, nil
		}
		return BioRow{}, err
	}

	row.Content = security.SanitizeBioHTML(row.Content)
	return row, nil
}

func UpdateBio(ctx context.Context, q db.Querier, input UpdateBioInput) (BioRow, error) {
	if input.Avatar != nil && !security.IsSafeAvatarURL(*input.Avatar) {
		return BioRow{}, NewError(ErrBadRequest, "Invalid avatar URL")
	}

	var sanitizedContent *string
	if input.Content != nil {
		clean := security.SanitizeBioHTML(*input.Content)
		if strings.TrimSpace(clean) == "" {
			return BioRow{}, NewError(ErrBadRequest, "Bio content cannot be empty")
		}
		sanitizedContent = &clean
	}

	var existing *BioRow
	const selectQ = `
		SELECT id, name, role, avatar, greeting, content, "createdAt", "updatedAt"
		FROM bio
		WHERE id = $1
		LIMIT 1
	`
	var ex BioRow
	if err := q.QueryRow(ctx, selectQ, DefaultBioID).Scan(
		&ex.ID, &ex.Name, &ex.Role, &ex.Avatar, &ex.Greeting, &ex.Content, &ex.CreatedAt, &ex.UpdatedAt,
	); err == nil {
		existing = &ex
	} else if !errors.Is(err, pgx.ErrNoRows) {
		return BioRow{}, err
	}

	name := DefaultBioName
	role := DefaultBioRole
	avatar := DefaultBioAvatar
	greeting := DefaultBioGreeting
	content := DefaultBioContent()
	if existing != nil {
		name = existing.Name
		role = existing.Role
		avatar = existing.Avatar
		greeting = existing.Greeting
		content = security.SanitizeBioHTML(existing.Content)
	}
	if input.Name != nil {
		name = *input.Name
	}
	if input.Role != nil {
		role = *input.Role
	}
	if input.Avatar != nil {
		avatar = *input.Avatar
	}
	if input.Greeting != nil {
		greeting = *input.Greeting
	}
	if sanitizedContent != nil {
		content = *sanitizedContent
	}

	now := time.Now().UTC()
	const upsertQ = `
		INSERT INTO bio (id, name, role, avatar, greeting, content, "createdAt", "updatedAt")
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
		ON CONFLICT (id) DO UPDATE SET
			name = EXCLUDED.name,
			role = EXCLUDED.role,
			avatar = EXCLUDED.avatar,
			greeting = EXCLUDED.greeting,
			content = EXCLUDED.content,
			"updatedAt" = EXCLUDED."updatedAt"
		RETURNING id, name, role, avatar, greeting, content, "createdAt", "updatedAt"
	`

	var updated BioRow
	err := q.QueryRow(ctx, upsertQ, DefaultBioID, name, role, avatar, greeting, content, now, now).Scan(
		&updated.ID,
		&updated.Name,
		&updated.Role,
		&updated.Avatar,
		&updated.Greeting,
		&updated.Content,
		&updated.CreatedAt,
		&updated.UpdatedAt,
	)
	if err != nil {
		return BioRow{}, NewError(ErrUpstream, "Failed to update bio")
	}

	return updated, nil
}
