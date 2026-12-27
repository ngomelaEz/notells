package main

import (
	"errors"
	"net/http"
	"net/url"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
)

type LiveClaims struct {
	UserID uint `json:"userId"`
	Email string `json:"email"`
	SessionID string `json:"sid"`
	jwt.RegisteredClaims
}

func validateLiveConfig(secret, frontendURL, appEnv string) error {
	if !strings.EqualFold(strings.TrimSpace(appEnv), "production") {
		return nil
	}
	if len(secret) < 32 {
		return errors.New("JWT_SECRET must be at least 32 characters in production")
	}
	u, err := url.Parse(strings.TrimSpace(frontendURL))
	if err != nil || !strings.EqualFold(u.Scheme, "https") || u.Host == "" || u.User != nil {
		return errors.New("FRONTEND_URL must be an absolute HTTPS URL in production")
	}
	return nil
}

func liveSecurityHeaders(production bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Header("X-Content-Type-Options", "nosniff")
		c.Header("X-Frame-Options", "DENY")
		c.Header("Referrer-Policy", "strict-origin-when-cross-origin")
		c.Header("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
		c.Header("Cache-Control", "no-store")
		if production {
			c.Header("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
		}
		c.Next()
	}
}

func liveCSRFProtection(frontendURL string) gin.HandlerFunc {
	parsed, _ := url.Parse(strings.TrimSpace(frontendURL))
	allowedOrigin := ""
	if parsed != nil && parsed.Scheme != "" && parsed.Host != "" && parsed.User == nil {
		allowedOrigin = strings.ToLower(parsed.Scheme + "://" + parsed.Host)
	}
	return func(c *gin.Context) {
		switch c.Request.Method {
		case http.MethodGet, http.MethodHead, http.MethodOptions:
			c.Next()
			return
		}
		if strings.TrimSpace(c.GetHeader("Authorization")) != "" {
			c.Next()
			return
		}
		if _, err := c.Cookie("auth_token"); err != nil {
			c.Next()
			return
		}
		origin, err := url.Parse(strings.TrimSpace(c.GetHeader("Origin")))
		if err != nil || origin == nil || origin.Scheme == "" || origin.Host == "" || origin.User != nil || origin.Path != "" || origin.RawQuery != "" || origin.Fragment != "" || allowedOrigin == "" || !strings.EqualFold(origin.Scheme+"://"+origin.Host, allowedOrigin) {
			c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"message": "invalid request origin"})
			return
		}
		c.Next()
	}
}
