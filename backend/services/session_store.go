package services

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/redis/go-redis/v9"
)

const sessionKeyPrefix = "notell:session:"

// SessionStore is the minimal shared registry contract used by API handlers
// and authentication middleware.
type SessionStore interface {
	Register(ctx context.Context, sessionID string, userID uint, ttl time.Duration) error
	Validate(ctx context.Context, sessionID string, userID uint) (bool, error)
	Revoke(ctx context.Context, sessionID string) error
	Ping(ctx context.Context) error
	Close() error
}

type RedisSessionStore struct {
	client *redis.Client
}

func NewRedisSessionStore(redisURL string) (*RedisSessionStore, error) {
	if strings.TrimSpace(redisURL) == "" {
		return nil, errors.New("REDIS_URL is required for shared sessions")
	}
	opts, err := redis.ParseURL(redisURL)
	if err != nil {
		return nil, fmt.Errorf("invalid REDIS_URL: %w", err)
	}
	client := redis.NewClient(opts)
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	if err := client.Ping(ctx).Err(); err != nil {
		_ = client.Close()
		return nil, fmt.Errorf("shared session store unavailable: %w", err)
	}
	return &RedisSessionStore{client: client}, nil
}

func sessionKey(sessionID string) string {
	return sessionKeyPrefix + sessionID
}

func (s *RedisSessionStore) Register(ctx context.Context, sessionID string, userID uint, ttl time.Duration) error {
	if s == nil || s.client == nil {
		return errors.New("shared session store unavailable")
	}
	if sessionID == "" || userID == 0 || ttl <= 0 {
		return errors.New("invalid session registration")
	}
	return s.client.Set(ctx, sessionKey(sessionID), strconv.FormatUint(uint64(userID), 10), ttl).Err()
}

func (s *RedisSessionStore) Validate(ctx context.Context, sessionID string, userID uint) (bool, error) {
	if s == nil || s.client == nil {
		return false, errors.New("shared session store unavailable")
	}
	if sessionID == "" || userID == 0 {
		return false, nil
	}
	value, err := s.client.Get(ctx, sessionKey(sessionID)).Result()
	if errors.Is(err, redis.Nil) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return value == strconv.FormatUint(uint64(userID), 10), nil
}

func (s *RedisSessionStore) Revoke(ctx context.Context, sessionID string) error {
	if s == nil || s.client == nil {
		return errors.New("shared session store unavailable")
	}
	if sessionID == "" {
		return errors.New("session ID is required")
	}
	return s.client.Del(ctx, sessionKey(sessionID)).Err()
}

func (s *RedisSessionStore) Ping(ctx context.Context) error {
	if s == nil || s.client == nil {
		return errors.New("shared session store unavailable")
	}
	return s.client.Ping(ctx).Err()
}

func (s *RedisSessionStore) Close() error {
	if s == nil || s.client == nil {
		return nil
	}
	return s.client.Close()
}
