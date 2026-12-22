package services

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/puruhitaaa/sleek-portfolio/internal/config"
	"github.com/puruhitaaa/sleek-portfolio/internal/db"
)

const (
	cvSyncTimeout     = 5 * time.Second
	outboxRetryLimit  = 5
	maxOutboxAttempts = 10
)

type CvSiteSyncProject struct {
	ID          string  `json:"id"`
	Name        string  `json:"name"`
	Description string  `json:"description"`
	Image       string  `json:"image"`
	WebsiteLink *string `json:"websiteLink"`
	GithubLink  *string `json:"githubLink"`
	YoutubeLink *string `json:"youtubeLink"`
	IsPinned    bool    `json:"isPinned"`
	IsPublished bool    `json:"isPublished"`
}

type SyncResult struct {
	Skipped bool
	OK      bool
	Error   string
}

func projectToSyncPayload(p ProjectRow) CvSiteSyncProject {
	return CvSiteSyncProject{
		ID:          p.ID,
		Name:        p.Name,
		Description: p.Description,
		Image:       p.Image,
		WebsiteLink: p.WebsiteLink,
		GithubLink:  p.GithubLink,
		YoutubeLink: p.YoutubeLink,
		IsPinned:    p.IsPinned != nil && *p.IsPinned,
		IsPublished: p.IsPublished != nil && *p.IsPublished,
	}
}

func SyncProjectToCvSite(
	ctx context.Context,
	cfg config.Env,
	client *http.Client,
	action string,
	project *CvSiteSyncProject,
	deleteID string,
) SyncResult {
	syncURL := cfg.CvSiteSyncURL
	secret := cfg.CvSiteSyncSecret

	if syncURL == "" && secret == "" {
		return SyncResult{Skipped: true}
	}
	if syncURL == "" || secret == "" {
		log.Printf("[cv-site-sync] partially configured; set both CV_SITE_SYNC_URL and CV_SITE_SYNC_SECRET")
		return SyncResult{Skipped: true}
	}
	if cfg.IsProduction() && !strings.HasPrefix(syncURL, "https://") {
		log.Printf("[cv-site-sync] refusing non-HTTPS URL in production")
		return SyncResult{Skipped: true}
	}

	var bodyObj any
	if action == "delete" {
		bodyObj = map[string]any{"action": "delete", "id": deleteID}
	} else {
		if project == nil {
			return SyncResult{Skipped: false, OK: false, Error: "cv-site upsert requires a project payload"}
		}
		bodyObj = map[string]any{"action": "upsert", "project": project}
	}

	raw, err := json.Marshal(bodyObj)
	if err != nil {
		return SyncResult{Skipped: false, OK: false, Error: err.Error()}
	}

	reqCtx, cancel := context.WithTimeout(ctx, cvSyncTimeout)
	defer cancel()

	req, err := http.NewRequestWithContext(reqCtx, http.MethodPost, syncURL, bytes.NewReader(raw))
	if err != nil {
		return SyncResult{Skipped: false, OK: false, Error: err.Error()}
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("x-sync-secret", secret)

	if client == nil {
		client = http.DefaultClient
	}
	resp, err := client.Do(req)
	if err != nil {
		log.Printf("[cv-site-sync] request error: %v", err)
		return SyncResult{Skipped: false, OK: false, Error: err.Error()}
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		msg := fmt.Sprintf("cv-site sync failed: %d %s", resp.StatusCode, resp.Status)
		log.Printf("[cv-site-sync] %s", msg)
		return SyncResult{Skipped: false, OK: false, Error: msg}
	}

	return SyncResult{Skipped: false, OK: true}
}

func queueFailedSync(
	ctx context.Context,
	pool db.DB,
	action string,
	projectID string,
	project *CvSiteSyncProject,
	errMsg string,
) error {
	var projectJSON []byte
	if action == "upsert" && project != nil {
		var err error
		projectJSON, err = json.Marshal(project)
		if err != nil {
			return err
		}
	}

	tx, err := pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if _, err := tx.Exec(ctx, `DELETE FROM cv_site_sync_outbox WHERE project_id = $1`, projectID); err != nil {
		return err
	}

	now := time.Now().UTC()
	var projectArg any
	if projectJSON != nil {
		projectArg = projectJSON
	}
	if _, err := tx.Exec(
		ctx,
		`INSERT INTO cv_site_sync_outbox (id, action, project_id, project, attempts, last_error, created_at, updated_at)
		 VALUES ($1, $2, $3, $4, 1, $5, $6, $7)`,
		db.NewID(), action, projectID, projectArg, errMsg, now, now,
	); err != nil {
		return err
	}

	return tx.Commit(ctx)
}

type outboxEntry struct {
	ID        string
	Action    string
	ProjectID string
	Project   []byte
	Attempts  int
}

func RetryPendingCvSiteSyncs(ctx context.Context, pool db.DB, cfg config.Env, client *http.Client) {
	if cfg.CvSiteSyncURL == "" || cfg.CvSiteSyncSecret == "" || pool == nil {
		return
	}

	rows, err := pool.Query(
		ctx,
		`SELECT id, action, project_id, project, attempts
		 FROM cv_site_sync_outbox
		 WHERE attempts < $1
		 ORDER BY created_at ASC
		 LIMIT $2`,
		maxOutboxAttempts, outboxRetryLimit,
	)
	if err != nil {
		log.Printf("[cv-site-sync] failed to query outbox: %v", err)
		return
	}
	var pending []outboxEntry
	for rows.Next() {
		var e outboxEntry
		if scanErr := rows.Scan(&e.ID, &e.Action, &e.ProjectID, &e.Project, &e.Attempts); scanErr == nil {
			pending = append(pending, e)
		}
	}
	rows.Close()

	for _, entry := range pending {
		if entry.Action != "upsert" && entry.Action != "delete" {
			_, _ = pool.Exec(ctx, `DELETE FROM cv_site_sync_outbox WHERE id = $1`, entry.ID)
			continue
		}

		var payload *CvSiteSyncProject
		if entry.Action == "upsert" {
			var p CvSiteSyncProject
			if len(entry.Project) == 0 || json.Unmarshal(entry.Project, &p) != nil || p.ID == "" || p.Name == "" {
				_, _ = pool.Exec(ctx, `DELETE FROM cv_site_sync_outbox WHERE id = $1`, entry.ID)
				continue
			}
			payload = &p
		}

		res := SyncProjectToCvSite(ctx, cfg, client, entry.Action, payload, entry.ProjectID)
		if res.Skipped {
			return
		}
		if res.OK {
			_, _ = pool.Exec(ctx, `DELETE FROM cv_site_sync_outbox WHERE id = $1`, entry.ID)
			continue
		}

		_, _ = pool.Exec(
			ctx,
			`UPDATE cv_site_sync_outbox SET attempts = $1, last_error = $2, updated_at = $3 WHERE id = $4`,
			entry.Attempts+1, res.Error, time.Now().UTC(), entry.ID,
		)
	}
}

func SyncProjectWithOutbox(
	ctx context.Context,
	pool db.DB,
	cfg config.Env,
	client *http.Client,
	action string,
	project *ProjectRow,
	deleteID string,
) {
	RetryPendingCvSiteSyncs(ctx, pool, cfg, client)

	var syncProj *CvSiteSyncProject
	projectID := deleteID
	if action == "upsert" && project != nil {
		sp := projectToSyncPayload(*project)
		syncProj = &sp
		projectID = project.ID
	}

	res := SyncProjectToCvSite(ctx, cfg, client, action, syncProj, projectID)
	if !res.Skipped && !res.OK && pool != nil {
		if err := queueFailedSync(ctx, pool, action, projectID, syncProj, res.Error); err != nil {
			log.Printf("[cv-site-sync] failed to queue outbox entry: %v", err)
		}
	}
}
