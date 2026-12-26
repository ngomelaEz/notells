package services

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"strconv"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

type Claims struct {
	UserID    uint   `json:"userId"`
	Email     string `json:"email"`
	SessionID string `json:"sid,omitempty"`
	jwt.RegisteredClaims
}

const tokenLifetime = 72 * time.Hour
const serviceTokenLifetime = 15 * time.Minute

// NewSessionID returns a 256-bit cryptographically random session identifier.
func NewSessionID() (string, error) {
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return "", fmt.Errorf("failed to generate session ID: %w", err)
	}
	return hex.EncodeToString(raw), nil
}

// GenerateToken remains available for legacy and non-session test callers.
// New browser sessions must use GenerateTokenWithSessionID.
func GenerateToken(userID uint, email, secret string) (string, error) {
	return generateToken(userID, email, secret, tokenLifetime, "")
}

func GenerateTokenWithSessionID(userID uint, email, secret, sessionID string) (string, error) {
	if sessionID == "" {
		return "", errors.New("session ID is required")
	}
	return generateToken(userID, email, secret, tokenLifetime, sessionID)
}

// GenerateServiceToken remains for internal service credentials that are not
// bound to an end-user browser session.
func GenerateServiceToken(userID uint, email, secret string) (string, error) {
	return generateToken(userID, email, secret, serviceTokenLifetime, "")
}

// GenerateServiceTokenWithSessionID keeps user-delegated service tokens
// revocable with the browser session that requested them.
func GenerateServiceTokenWithSessionID(userID uint, email, secret, sessionID string) (string, error) {
	if sessionID == "" {
		return "", errors.New("session ID is required")
	}
	return generateToken(userID, email, secret, serviceTokenLifetime, sessionID)
}

func generateToken(userID uint, email, secret string, lifetime time.Duration, sessionID string) (string, error) {
	if userID == 0 {
		return "", errors.New("invalid user ID")
	}
	if secret == "" {
		return "", errors.New("JWT secret is required")
	}

	now := time.Now()
	claims := Claims{
		UserID: userID,
		Email: email,
		SessionID: sessionID,
		RegisteredClaims: jwt.RegisteredClaims{
			ExpiresAt: jwt.NewNumericDate(now.Add(lifetime)),
			IssuedAt: jwt.NewNumericDate(now),
			NotBefore: jwt.NewNumericDate(now),
			Issuer: "notell-api",
			Subject: fmt.Sprintf("%d", userID),
		},
	}

	token := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	tokenString, err := token.SignedString([]byte(secret))
	if err != nil {
		return "", fmt.Errorf("failed to sign token: %w", err)
	}
	return tokenString, nil
}

func ValidateToken(tokenString, secret string) (*Claims, error) {
	if tokenString == "" {
		return nil, errors.New("token is required")
	}
	if secret == "" {
		return nil, errors.New("JWT secret is required")
	}

	token, err := jwt.ParseWithClaims(tokenString, &Claims{}, func(t *jwt.Token) (interface{}, error) {
		if t.Method != jwt.SigningMethodHS256 {
			return nil, fmt.Errorf("unexpected signing method: %v", t.Header["alg"])
		}
		return []byte(secret), nil
	}, jwt.WithIssuer("notell-api"))

	if err != nil {
		return nil, err
	}

	claims, ok := token.Claims.(*Claims)
	if !ok || !token.Valid || claims.UserID == 0 {
		return nil, errors.New("invalid or expired token claims")
	}
	if claims.Subject != strconv.FormatUint(uint64(claims.UserID), 10) {
		return nil, errors.New("token subject does not match user ID")
	}
	return claims, nil
}
