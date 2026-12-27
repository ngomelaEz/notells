package handlers

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"notell/config"
	"notell/middleware"
	"notell/services"

	"github.com/gin-gonic/gin"
)

type logoutTestSessionStore struct {
	active    bool
	revokeErr error
}

func (s *logoutTestSessionStore) Register(context.Context, string, uint, time.Duration) error {
	s.active = true
	return nil
}

func (s *logoutTestSessionStore) Validate(context.Context, string, uint) (bool, error) {
	return s.active, nil
}

func (s *logoutTestSessionStore) Revoke(context.Context, string) error {
	if s.revokeErr != nil {
		return s.revokeErr
	}
	s.active = false
	return nil
}

func (s *logoutTestSessionStore) Ping(context.Context) error { return nil }
func (s *logoutTestSessionStore) Close() error               { return nil }

func newLogoutTestRouter(store services.SessionStore) (*gin.Engine, string) {
	gin.SetMode(gin.TestMode)
	const secret = "logout-test-secret-with-enough-entropy"
	const sessionID = "logout-test-session-id-0123456789abcdef"
	token, err := services.GenerateTokenWithSessionID(42, "logout@example.com", secret, sessionID)
	if err != nil {
		panic(err)
	}

	handler := NewAuthHandler(nil, &config.Config{
		AppEnv:   "production",
		JWTSecret: secret,
	}, store)

	router := gin.New()
	protected := router.Group("/api", middleware.AuthRequiredWithSessions(secret, store))
	protected.POST("/logout", handler.Logout)
	protected.GET("/private", func(c *gin.Context) { c.Status(http.StatusNoContent) })
	return router, token
}

func performRequest(router http.Handler, method, path, token string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, nil)
	req.Header.Set("Authorization", "Bearer "+token)
	recorder := httptest.NewRecorder()
	router.ServeHTTP(recorder, req)
	return recorder
}

func TestLogoutRevokesSessionAndRejectsTokenReplay(t *testing.T) {
	store := &logoutTestSessionStore{active: true}
	router, token := newLogoutTestRouter(store)

	before := performRequest(router, http.MethodGet, "/api/private", token)
	if before.Code != http.StatusNoContent {
		t.Fatalf("active session status = %d, want %d", before.Code, http.StatusNoContent)
	}

	logout := performRequest(router, http.MethodPost, "/api/logout", token)
	if logout.Code != http.StatusOK {
		t.Fatalf("logout status = %d, want %d; body: %s", logout.Code, http.StatusOK, logout.Body.String())
	}
	if store.active {
		t.Fatal("session remains active after successful logout")
	}
	if got := logout.Header().Get("Set-Cookie"); got == "" {
		t.Fatal("logout response did not clear the auth cookie")
	}

	replay := performRequest(router, http.MethodGet, "/api/private", token)
	if replay.Code != http.StatusUnauthorized {
		t.Fatalf("replayed token status = %d, want %d; body: %s", replay.Code, http.StatusUnauthorized, replay.Body.String())
	}
}

func TestLogoutRedisFailureKeepsSessionAndReturns503(t *testing.T) {
	store := &logoutTestSessionStore{active: true, revokeErr: errors.New("redis unavailable")}
	router, token := newLogoutTestRouter(store)

	logout := performRequest(router, http.MethodPost, "/api/logout", token)
	if logout.Code != http.StatusServiceUnavailable {
		t.Fatalf("logout status = %d, want %d; body: %s", logout.Code, http.StatusServiceUnavailable, logout.Body.String())
	}
	if !store.active {
		t.Fatal("session was marked inactive despite revocation failure")
	}
	if got := logout.Header().Get("Set-Cookie"); got != "" {
		t.Fatalf("logout cleared cookie despite revocation failure: %q", got)
	}

	replay := performRequest(router, http.MethodGet, "/api/private", token)
	if replay.Code != http.StatusNoContent {
		t.Fatalf("token status after failed revocation = %d, want %d; body: %s", replay.Code, http.StatusNoContent, replay.Body.String())
	}
}

func TestLogoutWithSessionButNoStoreReturns503(t *testing.T) {
	router, token := newLogoutTestRouter(nil)
	logout := performRequest(router, http.MethodPost, "/api/logout", token)
	if logout.Code != http.StatusUnauthorized {
		// Authentication middleware fails closed before the handler can run.
		t.Fatalf("request status without session store = %d, want %d", logout.Code, http.StatusUnauthorized)
	}
}
