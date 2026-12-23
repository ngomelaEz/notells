package middleware

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"notell/services"

	"github.com/gin-gonic/gin"
)

type testSessionStore struct {
	active bool
	err error
}

func (s testSessionStore) Register(context.Context, string, uint, time.Duration) error { return nil }
func (s testSessionStore) Validate(context.Context, string, uint) (bool, error) { return s.active, s.err }
func (s testSessionStore) Revoke(context.Context, string) error { return nil }
func (s testSessionStore) Ping(context.Context) error { return s.err }
func (s testSessionStore) Close() error { return nil }

func authStatus(t *testing.T, token string, store services.SessionStore) int {
	t.Helper()
	gin.SetMode(gin.TestMode)
	router := gin.New()
	router.Use(AuthRequiredWithSessions("test-secret-with-enough-entropy-for-unit-tests", store))
	router.GET("/private", func(c *gin.Context) { c.Status(http.StatusNoContent) })
	req := httptest.NewRequest(http.MethodGet, "/private", nil)
	req.Header.Set("Authorization", "Bearer "+token)
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	return rec.Code
}

func TestAuthRequiredWithSessionsChecksRedis(t *testing.T) {
	const secret = "test-secret-with-enough-entropy-for-unit-tests"
	token, err := services.GenerateTokenWithSessionID(9, "user@example.com", secret, "a-valid-session-id")
	if err != nil { t.Fatal(err) }

	if got := authStatus(t, token, testSessionStore{active: true}); got != http.StatusNoContent {
		t.Fatalf("active session status = %d, want %d", got, http.StatusNoContent)
	}
	if got := authStatus(t, token, testSessionStore{}); got != http.StatusUnauthorized {
		t.Fatalf("missing session status = %d, want %d", got, http.StatusUnauthorized)
	}
	if got := authStatus(t, token, testSessionStore{err: errors.New("redis unavailable")}); got != http.StatusUnauthorized {
		t.Fatalf("Redis failure status = %d, want %d", got, http.StatusUnauthorized)
	}
	if got := authStatus(t, token, nil); got != http.StatusUnauthorized {
		t.Fatalf("missing registry status = %d, want %d", got, http.StatusUnauthorized)
	}
}

func TestAuthRequiredWithSessionsAllowsLegacyTokenDuringMigration(t *testing.T) {
	const secret = "test-secret-with-enough-entropy-for-unit-tests"
	token, err := services.GenerateToken(9, "user@example.com", secret)
	if err != nil { t.Fatal(err) }
	if got := authStatus(t, token, nil); got != http.StatusNoContent {
		t.Fatalf("legacy token status = %d, want %d", got, http.StatusNoContent)
	}
}
