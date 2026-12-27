package main

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
)

func TestValidateLiveConfig(t *testing.T) {
	if err := validateLiveConfig("short", "https://notell.example", "production"); err == nil { t.Fatal("expected short production secret to fail") }
	if err := validateLiveConfig("01234567890123456789012345678901", "http://notell.example", "production"); err == nil { t.Fatal("expected non-HTTPS frontend to fail") }
	if err := validateLiveConfig("01234567890123456789012345678901", "https://notell.example", "production"); err != nil { t.Fatalf("valid production config rejected: %v", err) }
}

func TestLiveCSRFProtection(t *testing.T) {
	gin.SetMode(gin.TestMode)
	router := gin.New()
	router.Use(liveCSRFProtection("https://notell.example"))
	router.POST("/change", func(c *gin.Context) { c.Status(http.StatusNoContent) })

	tests := []struct { name, origin string; want int }{
		{"trusted origin", "https://notell.example", http.StatusNoContent},
		{"untrusted origin", "https://attacker.example", http.StatusForbidden},
		{"origin with path", "https://notell.example/evil", http.StatusForbidden},
		{"missing origin", "", http.StatusForbidden},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodPost, "/change", nil)
			req.AddCookie(&http.Cookie{Name:"auth_token", Value:"cookie-token"})
			if tt.origin != "" { req.Header.Set("Origin", tt.origin) }
			res := httptest.NewRecorder()
			router.ServeHTTP(res, req)
			if res.Code != tt.want { t.Fatalf("status=%d want=%d", res.Code, tt.want) }
		})
	}
}

func TestLiveAuthBindsSubjectToUserID(t *testing.T) {
	gin.SetMode(gin.TestMode)
	const secret = "live-service-test-secret-with-enough-length"
	router := gin.New()
	router.Use(authMiddleware(secret, fakeSessionValidator{valid: true}))
	router.GET("/protected", func(c *gin.Context) { c.Status(http.StatusOK) })
	for _, tt := range []struct { name string; userID uint; subject string; want int }{
		{"matching claims", 42, "42", http.StatusOK},
		{"mismatched subject", 42, "43", http.StatusUnauthorized},
		{"missing user id", 0, "42", http.StatusUnauthorized},
	} {
		t.Run(tt.name, func(t *testing.T) {
			claims := LiveClaims{UserID:tt.userID, SessionID: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", RegisteredClaims:jwt.RegisteredClaims{Issuer:"notell-api", Subject:tt.subject, IssuedAt:jwt.NewNumericDate(time.Now()), NotBefore:jwt.NewNumericDate(time.Now().Add(-time.Second)), ExpiresAt:jwt.NewNumericDate(time.Now().Add(time.Minute))}}
			token, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString([]byte(secret))
			if err != nil { t.Fatal(err) }
			req := httptest.NewRequest(http.MethodGet, "/protected", nil)
			req.Header.Set("Authorization", "Bearer "+token)
			res := httptest.NewRecorder()
			router.ServeHTTP(res, req)
			if res.Code != tt.want { t.Fatalf("status=%d want=%d", res.Code, tt.want) }
		})
	}
}
