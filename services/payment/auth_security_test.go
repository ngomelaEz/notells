package main

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
)

func signedPaymentTestToken(t *testing.T, secret string, userID uint, subject string) string {
	t.Helper()
	claims := paymentAuthClaims{
		UserID: userID,
		SessionID: "test-session",
		RegisteredClaims: jwt.RegisteredClaims{
			Issuer:    "notell-api",
			Subject:   subject,
			IssuedAt:  jwt.NewNumericDate(time.Now()),
			NotBefore: jwt.NewNumericDate(time.Now().Add(-time.Second)),
			ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Minute)),
		},
	}
	token, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString([]byte(secret))
	if err != nil {
		t.Fatalf("sign token: %v", err)
	}
	return token
}

func TestPaymentAuthRequiresSubjectToMatchUserID(t *testing.T) {
	gin.SetMode(gin.TestMode)
	const secret = "test-secret-with-sufficient-entropy-for-payment-auth"
	server := &Server{cfg: Config{JWTSecret: secret}, sessions: fakeSessionValidator{valid: true}}

	tests := []struct {
		name       string
		userID     uint
		subject    string
		wantStatus int
	}{
		{name: "matching identity", userID: 42, subject: "42", wantStatus: http.StatusOK},
		{name: "mismatched subject", userID: 42, subject: "43", wantStatus: http.StatusUnauthorized},
		{name: "missing user ID", userID: 0, subject: "42", wantStatus: http.StatusUnauthorized},
		{name: "mismatched zero subject", userID: 42, subject: "0", wantStatus: http.StatusUnauthorized},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			router := gin.New()
			router.Use(server.auth)
			router.GET("/protected", func(c *gin.Context) { c.Status(http.StatusOK) })
			request := httptest.NewRequest(http.MethodGet, "/protected", nil)
			request.Header.Set("Authorization", "Bearer "+signedPaymentTestToken(t, secret, test.userID, test.subject))
			response := httptest.NewRecorder()
			router.ServeHTTP(response, request)
			if response.Code != test.wantStatus {
				t.Fatalf("status = %d, want %d", response.Code, test.wantStatus)
			}
		})
	}
}
