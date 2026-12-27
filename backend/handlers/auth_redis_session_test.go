package handlers

import (
	"context"
	"net/http"
	"os"
	"testing"
	"time"

	"notell/config"
	"notell/middleware"
	"notell/services"

	"github.com/gin-gonic/gin"
)

// TestLogoutRevokesRedisSessionAndRejectsTokenReplay exercises the real Redis
// session store through the HTTP handler and authentication middleware.
func TestLogoutRevokesRedisSessionAndRejectsTokenReplay(t *testing.T) {
	redisURL := os.Getenv("REDIS_URL")
	if redisURL == "" {
		t.Skip("REDIS_URL is not configured; CI supplies an isolated Redis instance")
	}

	store, err := services.NewRedisSessionStore(redisURL)
	if err != nil {
		t.Fatalf("connect to Redis session store: %v", err)
	}
	defer store.Close()

	const (
		secret    = "redis-logout-test-secret-with-sufficient-entropy"
		sessionID = "ci-logout-replay-session-20261227"
		userID    = uint(424242)
	)
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	_ = store.Revoke(ctx, sessionID)
	t.Cleanup(func() {
		cleanupCtx, cleanupCancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cleanupCancel()
		_ = store.Revoke(cleanupCtx, sessionID)
	})

	if err := store.Register(ctx, sessionID, userID, time.Minute); err != nil {
		t.Fatalf("register test session in Redis: %v", err)
	}
	token, err := services.GenerateTokenWithSessionID(userID, "redis-logout@example.test", secret, sessionID)
	if err != nil {
		t.Fatalf("generate test token: %v", err)
	}

	gin.SetMode(gin.TestMode)
	handler := NewAuthHandler(nil, &config.Config{
		AppEnv:    "production",
		JWTSecret: secret,
	}, store)
	router := gin.New()
	protected := router.Group("/api", middleware.AuthRequiredWithSessions(secret, store))
	protected.POST("/logout", handler.Logout)
	protected.GET("/private", func(c *gin.Context) { c.Status(http.StatusNoContent) })

	before := performRequest(router, http.MethodGet, "/api/private", token)
	if before.Code != http.StatusNoContent {
		t.Fatalf("request before logout returned %d, want %d; body: %s", before.Code, http.StatusNoContent, before.Body.String())
	}

	logout := performRequest(router, http.MethodPost, "/api/logout", token)
	if logout.Code != http.StatusOK {
		t.Fatalf("logout returned %d, want %d; body: %s", logout.Code, http.StatusOK, logout.Body.String())
	}
	if cookie := logout.Header().Get("Set-Cookie"); cookie == "" {
		t.Fatal("logout response did not clear the auth cookie")
	}

	replay := performRequest(router, http.MethodGet, "/api/private", token)
	if replay.Code != http.StatusUnauthorized {
		t.Fatalf("replayed pre-logout token returned %d, want %d; body: %s", replay.Code, http.StatusUnauthorized, replay.Body.String())
	}
}
