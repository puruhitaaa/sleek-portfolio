package chat

import (
	"context"
	"errors"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"golang.org/x/sync/errgroup"

	"github.com/puruhitaaa/sleek-portfolio/internal/db"
	"github.com/puruhitaaa/sleek-portfolio/internal/security"
)

var hrefExtractRe = regexp.MustCompile(`(?i)href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))`)

type LivePortfolioContext struct {
	IsEmpty         bool
	OwnerName       string
	ContextText     string
	DynamicKeywords map[string]struct{}
	AllowedLinks    []string
}

func extractSafeHrefsFromHTML(rawHTML string) []string {
	matches := hrefExtractRe.FindAllStringSubmatch(rawHTML, -1)
	var links []string
	for _, m := range matches {
		candidate := strings.TrimSpace(m[1])
		if candidate == "" {
			candidate = strings.TrimSpace(m[2])
		}
		if candidate == "" {
			candidate = strings.TrimSpace(m[3])
		}
		if candidate != "" && security.IsSafeLinkURL(candidate) {
			links = append(links, candidate)
		}
	}
	return links
}

type bioSnap struct {
	name     string
	role     string
	greeting string
	content  string
	found    bool
}

type projectSnap struct {
	name        string
	description string
	websiteLink *string
	githubLink  *string
	youtubeLink *string
}

type postSnap struct {
	id        string
	title     string
	content   string
	createdAt time.Time
}

type logSnap struct {
	title     string
	category  string
	content   string
	createdAt time.Time
}

// LoadLivePortfolioContext reads a strictly live, uncached public snapshot from PostgreSQL.
// Explicitly excludes guestbook comments, auth tables, outbox, and unpublished rows.
func LoadLivePortfolioContext(ctx context.Context, q db.Querier) (LivePortfolioContext, error) {
	var (
		bioRow      bioSnap
		projectRows []projectSnap
		postRows    []postSnap
		logRows     []logSnap
	)

	g, gCtx := errgroup.WithContext(ctx)

	g.Go(func() error {
		err := q.QueryRow(
			gCtx,
			`SELECT name, role, greeting, content FROM bio WHERE id = 'default' LIMIT 1`,
		).Scan(&bioRow.name, &bioRow.role, &bioRow.greeting, &bioRow.content)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil
			}
			return err
		}
		bioRow.found = true
		return nil
	})

	g.Go(func() error {
		rows, err := q.Query(
			gCtx,
			`SELECT name, description, website_link, github_link, youtube_link
			 FROM projects
			 WHERE is_published = true
			 ORDER BY COALESCE(is_pinned, false) DESC, "createdAt" DESC
			 LIMIT 20`,
		)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var p projectSnap
			if err := rows.Scan(&p.name, &p.description, &p.websiteLink, &p.githubLink, &p.youtubeLink); err != nil {
				return err
			}
			projectRows = append(projectRows, p)
		}
		return rows.Err()
	})

	g.Go(func() error {
		rows, err := q.Query(
			gCtx,
			`SELECT id, title, content, "createdAt"
			 FROM posts
			 WHERE is_published = true
			 ORDER BY COALESCE(is_pinned, false) DESC, "createdAt" DESC
			 LIMIT 10`,
		)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var p postSnap
			if err := rows.Scan(&p.id, &p.title, &p.content, &p.createdAt); err != nil {
				return err
			}
			postRows = append(postRows, p)
		}
		return rows.Err()
	})

	g.Go(func() error {
		rows, err := q.Query(
			gCtx,
			`SELECT title, category, content, "createdAt"
			 FROM logs
			 WHERE is_published = true
			 ORDER BY "createdAt" DESC
			 LIMIT 10`,
		)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var l logSnap
			if err := rows.Scan(&l.title, &l.category, &l.content, &l.createdAt); err != nil {
				return err
			}
			logRows = append(logRows, l)
		}
		return rows.Err()
	})

	if err := g.Wait(); err != nil {
		return LivePortfolioContext{}, err
	}

	var keywordSources []string
	allowedLinkSet := make(map[string]struct{})
	var allowedLinksOrder []string
	addLink := func(link string) {
		if _, exists := allowedLinkSet[link]; !exists {
			allowedLinkSet[link] = struct{}{}
			allowedLinksOrder = append(allowedLinksOrder, link)
		}
	}

	var sections []string
	ownerName := ""
	hasContent := false

	if bioRow.found {
		bioName := strings.TrimSpace(bioRow.name)
		bioRole := strings.TrimSpace(bioRow.role)
		bioGreeting := strings.TrimSpace(bioRow.greeting)
		bioPlain := security.HTMLToPlainText(bioRow.content)
		ownerName = bioName

		if bioName != "" || bioRole != "" || bioGreeting != "" || bioPlain != "" {
			hasContent = true
			keywordSources = append(keywordSources, bioName, bioRole, bioGreeting, bioPlain)
			for _, href := range extractSafeHrefsFromHTML(bioRow.content) {
				addLink(href)
			}

			lines := []string{"BIO:"}
			if bioName != "" {
				lines = append(lines, "Name: "+EscapePromptXML(bioName))
			}
			if bioRole != "" {
				lines = append(lines, "Role: "+EscapePromptXML(bioRole))
			}
			if bioGreeting != "" {
				lines = append(lines, "Greeting: "+EscapePromptXML(bioGreeting))
			}
			if bioPlain != "" {
				lines = append(lines, "About: "+EscapePromptXML(bioPlain))
			}
			sections = append(sections, strings.Join(lines, "\n"))
		}
	}

	if len(projectRows) > 0 {
		hasContent = true
		lines := []string{"PROJECTS:"}
		for _, proj := range projectRows {
			name := strings.TrimSpace(proj.name)
			desc := security.HTMLToPlainText(proj.description)
			keywordSources = append(keywordSources, name, desc)

			var links []string
			for _, rawLink := range []*string{proj.websiteLink, proj.githubLink, proj.youtubeLink} {
				if rawLink == nil {
					continue
				}
				trimmed := strings.TrimSpace(*rawLink)
				if trimmed != "" && security.IsSafeLinkURL(trimmed) {
					addLink(trimmed)
					links = append(links, EscapePromptXML(trimmed))
				}
			}

			var b strings.Builder
			b.WriteString("- ")
			b.WriteString(EscapePromptXML(name))
			if desc != "" {
				b.WriteString(": ")
				b.WriteString(EscapePromptXML(desc))
			}
			if len(links) > 0 {
				b.WriteString(" (Links: ")
				b.WriteString(strings.Join(links, ", "))
				b.WriteString(")")
			}
			lines = append(lines, b.String())
		}
		sections = append(sections, strings.Join(lines, "\n"))
	}

	if len(postRows) > 0 {
		hasContent = true
		lines := []string{"POSTS:"}
		for _, post := range postRows {
			title := strings.TrimSpace(post.title)
			excerpt := ClampText(security.HTMLToPlainText(post.content), 350)
			path := "/posts/" + post.id
			date := ""
			if !post.createdAt.IsZero() {
				date = post.createdAt.UTC().Format("2006-01-02")
			}
			keywordSources = append(keywordSources, title, excerpt)
			if security.IsSafeLinkURL(path) {
				addLink(path)
			}

			var b strings.Builder
			b.WriteString("- ")
			b.WriteString(EscapePromptXML(title))
			if date != "" {
				b.WriteString(" [")
				b.WriteString(date)
				b.WriteString("]")
			}
			b.WriteString(" (")
			b.WriteString(path)
			b.WriteString("): ")
			b.WriteString(EscapePromptXML(excerpt))
			lines = append(lines, b.String())
		}
		sections = append(sections, strings.Join(lines, "\n"))
	}

	if len(logRows) > 0 {
		hasContent = true
		lines := []string{"LOGS:"}
		for _, entry := range logRows {
			title := strings.TrimSpace(entry.title)
			cat := strings.TrimSpace(entry.category)
			excerpt := ClampText(security.HTMLToPlainText(entry.content), 200)
			date := ""
			if !entry.createdAt.IsZero() {
				date = entry.createdAt.UTC().Format("2006-01-02")
			}
			keywordSources = append(keywordSources, title, cat, excerpt)

			var b strings.Builder
			b.WriteString("- ")
			b.WriteString(EscapePromptXML(title))
			if cat != "" {
				b.WriteString(" (")
				b.WriteString(EscapePromptXML(cat))
				b.WriteString(")")
			}
			if date != "" {
				b.WriteString(" [")
				b.WriteString(date)
				b.WriteString("]")
			}
			b.WriteString(": ")
			b.WriteString(EscapePromptXML(excerpt))
			lines = append(lines, b.String())
		}
		sections = append(sections, strings.Join(lines, "\n"))
	}

	return LivePortfolioContext{
		IsEmpty:         !hasContent,
		OwnerName:       ownerName,
		ContextText:     ClampText(strings.Join(sections, "\n\n"), MaxContextChars),
		DynamicKeywords: ExtractDynamicKeywords(keywordSources),
		AllowedLinks:    allowedLinksOrder,
	}, nil
}
