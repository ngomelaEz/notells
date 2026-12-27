package main

import (
 "context"
 "encoding/hex"
 "errors"
 "fmt"
 "os"
 "strconv"
 "strings"
 "time"

 "github.com/golang-jwt/jwt/v5"
 "github.com/redis/go-redis/v9"
)

const sharedSessionKeyPrefix = "notell:session:"

type LiveClaims struct { UserID uint `json:"userId"`; Email string `json:"email"`; SessionID string `json:"sid"`; jwt.RegisteredClaims }

type sessionValidator interface {
 Validate(context.Context, string, string) (bool, error)
 Ping(context.Context) error
}

type redisSessionValidator struct { client *redis.Client }

func newRedisSessionValidator(redisURL string) (*redisSessionValidator, error) {
 if strings.TrimSpace(redisURL) == "" { return nil, errors.New("REDIS_URL is required for shared session validation") }
 opts, err := redis.ParseURL(redisURL); if err != nil { return nil, fmt.Errorf("invalid REDIS_URL: %w", err) }
 client := redis.NewClient(opts)
 ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second); defer cancel()
 if err := client.Ping(ctx).Err(); err != nil { _ = client.Close(); return nil, fmt.Errorf("shared session registry unavailable: %w", err) }
 return &redisSessionValidator{client: client}, nil
}

func (s *redisSessionValidator) Validate(ctx context.Context, sid, userID string) (bool, error) {
 if s == nil || s.client == nil { return false, errors.New("shared session registry unavailable") }
 if len(sid) != 64 || userID == "" { return false, nil }; if _, err := hex.DecodeString(sid); err != nil { return false, nil }
 value, err := s.client.Get(ctx, sharedSessionKeyPrefix+sid).Result()
 if errors.Is(err, redis.Nil) { return false, nil }
 if err != nil { return false, err }
 return value == userID, nil
}
func (s *redisSessionValidator) Ping(ctx context.Context) error {
 if s == nil || s.client == nil { return errors.New("shared session registry unavailable") }
 return s.client.Ping(ctx).Err()
}
func (s *redisSessionValidator) Close() error { if s == nil || s.client == nil { return nil }; return s.client.Close() }

// validateUserSession supports only a bounded legacy-token transition. Tokens
// without sid are accepted solely when issued before the fixed migration cutoff
// and expire no later than 72 hours after it. All newer tokens require Redis.
func validateUserSession(ctx context.Context, sessions sessionValidator, sid, userID string, claims jwt.RegisteredClaims) (bool, error) {
 if sid == "" {
  cutoffRaw := strings.TrimSpace(os.Getenv("SESSION_LEGACY_TOKEN_CUTOFF"))
  cutoff, err := strconv.ParseInt(cutoffRaw, 10, 64)
  if err != nil || cutoff <= 0 || claims.IssuedAt == nil || claims.ExpiresAt == nil { return false, nil }
  deadline := cutoff + int64((72*time.Hour).Seconds())
  now := time.Now().Unix()
  return claims.IssuedAt.Unix() <= cutoff && claims.ExpiresAt.Unix() <= deadline && now <= deadline, nil
 }
 if sessions == nil { return false, errors.New("shared session registry unavailable") }
 return sessions.Validate(ctx, sid, userID)
}
