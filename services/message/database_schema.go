package main

import (
	"fmt"
	"net/url"
	"regexp"
	"strings"

	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

var validDatabaseSchema = regexp.MustCompile(`^[a-z][a-z0-9_]*$`)

// databaseDSNWithSchema creates the service-owned schema, then sets search_path
// for every connection opened from the returned DSN.
func databaseDSNWithSchema(dsn, schema string) (string, error) {
	schema = strings.TrimSpace(schema)
	if schema == "" {
		schema = "public"
	}
	if !validDatabaseSchema.MatchString(schema) {
		return "", fmt.Errorf("invalid DATABASE_SCHEMA %q", schema)
	}
	if strings.TrimSpace(dsn) == "" {
		return "", fmt.Errorf("DATABASE_URL is required")
	}

	bootstrap, err := gorm.Open(postgres.Open(dsn), &gorm.Config{})
	if err != nil {
		return "", fmt.Errorf("open database for schema bootstrap: %w", err)
	}
	if err := bootstrap.Exec(`CREATE SCHEMA IF NOT EXISTS "` + schema + `"`).Error; err != nil {
		if sqlDB, dbErr := bootstrap.DB(); dbErr == nil {
			_ = sqlDB.Close()
		}
		return "", fmt.Errorf("create database schema %q: %w", schema, err)
	}
	if sqlDB, err := bootstrap.DB(); err == nil {
		_ = sqlDB.Close()
	}

	if strings.Contains(dsn, "://") {
		u, err := url.Parse(dsn)
		if err != nil {
			return "", fmt.Errorf("parse DATABASE_URL: %w", err)
		}
		q := u.Query()
		options := strings.TrimSpace(q.Get("options"))
		if options != "" {
			options += " "
		}
		q.Set("options", options+"-c search_path="+schema)
		u.RawQuery = q.Encode()
		return u.String(), nil
	}

	return dsn + " options='-c search_path=" + schema + "'", nil
}
