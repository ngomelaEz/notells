package services

import (
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

func TestValidateTokenRequiresMatchingSubject(t *testing.T) {
	const secret = "test-secret-with-enough-entropy-for-unit-tests"

	valid, err := GenerateToken(42, "user@example.com", secret)
	if err != nil {
		t.Fatalf("GenerateToken() error = %v", err)
	}
	validated, err := ValidateToken(valid, secret)
	if err != nil {
		t.Fatalf("ValidateToken() rejected valid token: %v", err)
	}
	if validated.ID == "" {
		t.Fatal("GenerateToken() did not assign a session ID (JWT ID)")
	}

	second, err := GenerateToken(42, "user@example.com", secret)
	if err != nil {
		t.Fatalf("GenerateToken() second token error = %v", err)
	}
	secondClaims, err := ValidateToken(second, secret)
	if err != nil {
		t.Fatalf("ValidateToken() rejected second valid token: %v", err)
	}
	if secondClaims.ID == validated.ID {
		t.Fatal("GenerateToken() reused a session ID")
	}

	claims := Claims{
		UserID: 42,
		Email:  "user@example.com",
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   "43",
			Issuer:    "notell-api",
			IssuedAt:  jwt.NewNumericDate(time.Now()),
			NotBefore: jwt.NewNumericDate(time.Now().Add(-time.Second)),
			ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Minute)),
		},
	}
	token := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	mismatched, err := token.SignedString([]byte(secret))
	if err != nil {
		t.Fatalf("SignedString() error = %v", err)
	}
	if _, err := ValidateToken(mismatched, secret); err == nil {
		t.Fatal("ValidateToken() accepted token with mismatched subject")
	}
}
