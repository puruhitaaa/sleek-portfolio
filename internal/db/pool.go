package db

import (
	"context"
	"errors"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/puruhitaaa/sleek-portfolio/internal/config"
)

// Querier abstracts *pgxpool.Pool and pgx.Tx for unit testability.
type Querier interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
}

// DB extends Querier with transaction support.
type DB interface {
	Querier
	Begin(ctx context.Context) (pgx.Tx, error)
}

var (
	poolMu      sync.Mutex
	sharedPool  *pgxpool.Pool
	sharedDBURL string
)

// Pool lazily initializes and returns the process-wide pgxpool.Pool singleton.
// Using a mutex instead of sync.Once allows automatic recovery if a transient
// database startup error occurs on the first request.
func Pool(ctx context.Context) (*pgxpool.Pool, error) {
	cfg := config.Load()
	if cfg.DatabaseURL == "" {
		return nil, errors.New("DATABASE_URL is not configured")
	}

	poolMu.Lock()
	defer poolMu.Unlock()

	if sharedPool != nil && sharedDBURL == cfg.DatabaseURL {
		return sharedPool, nil
	}

	poolCfg, err := pgxpool.ParseConfig(cfg.DatabaseURL)
	if err != nil {
		return nil, err
	}

	poolCfg.MaxConns = 5
	poolCfg.MinConns = 0
	poolCfg.MaxConnIdleTime = 2 * time.Minute
	poolCfg.MaxConnLifetime = 15 * time.Minute
	poolCfg.HealthCheckPeriod = 30 * time.Second

	if cfg.PgxSimpleProtocol || strings.Contains(strings.ToLower(cfg.DatabaseURL), "pgbouncer=true") {
		poolCfg.ConnConfig.DefaultQueryExecMode = pgx.QueryExecModeSimpleProtocol
	}

	pool, err := pgxpool.NewWithConfig(ctx, poolCfg)
	if err != nil {
		return nil, err
	}

	if sharedPool != nil {
		sharedPool.Close()
	}
	sharedPool = pool
	sharedDBURL = cfg.DatabaseURL
	return sharedPool, nil
}
