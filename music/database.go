package main

import (
	"context"
	"fmt"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var musicSchemaPattern = regexp.MustCompile(`^[a-zA-Z_][a-zA-Z0-9_]*$`)

// newMusicPool creates the isolated music schema before setting it as the
// connection search path. Trend and rights tables therefore stay separate
// from the core, channel, live, message, and payment schemas.
func newMusicPool(ctx context.Context, dsn string) (*pgxpool.Pool, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	schema := strings.TrimSpace(envOr("MUSIC_DATABASE_SCHEMA", "music"))
	if !musicSchemaPattern.MatchString(schema) {
		return nil, fmt.Errorf("invalid MUSIC_DATABASE_SCHEMA")
	}

	bootstrapConfig, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		return nil, err
	}
	bootstrapConfig.MaxConns = 2
	bootstrapConfig.MinConns = 0
	bootstrapConfig.MaxConnIdleTime = 5 * time.Minute
	bootstrapPool, err := pgxpool.NewWithConfig(ctx, bootstrapConfig)
	if err != nil {
		return nil, err
	}
	defer bootstrapPool.Close()

	pingCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	if err := bootstrapPool.Ping(pingCtx); err != nil {
		return nil, err
	}
	if _, err := bootstrapPool.Exec(ctx, "CREATE SCHEMA IF NOT EXISTS "+pgx.Identifier{schema}.Sanitize()); err != nil {
		return nil, err
	}

	poolConfig, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		return nil, err
	}
	poolConfig.MaxConns = 10
	poolConfig.MinConns = 1
	poolConfig.MaxConnIdleTime = 5 * time.Minute
	poolConfig.ConnConfig.RuntimeParams["search_path"] = schema
	pool, err := pgxpool.NewWithConfig(ctx, poolConfig)
	if err != nil {
		return nil, err
	}
	if err := pool.Ping(pingCtx); err != nil {
		pool.Close()
		return nil, err
	}
	return pool, nil
}
