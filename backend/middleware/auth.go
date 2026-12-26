package middleware

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"

	"notell/services"

	"github.com/gin-gonic/gin"
)

const (
	ContextUserIDKey = "userId"
	ContextEmailKey = "email"
	ContextSessionIDKey = "sessionId"
)

func AuthRequired(jwtSecret string) gin.HandlerFunc {
	return AuthRequiredWithSessions(jwtSecret, nil)
}

// AuthRequiredWithSessions accepts legacy tokens during the staged migration,
// but any token carrying a sid must have a matching live Redis record.
func AuthRequiredWithSessions(jwtSecret string, sessions services.SessionStore) gin.HandlerFunc {
	return func(c *gin.Context) {
		tokenString, ok := requestToken(c)
		if !ok || tokenString == "" {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"message": "Authentication required"})
			return
		}
		claims, err := services.ValidateToken(tokenString, jwtSecret)
		if err != nil || claims.UserID == 0 {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"message": "Invalid or expired token"})
			return
		}
		if claims.SessionID != "" {
			if sessions == nil {
				c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"message": "Session validation unavailable"})
				return
			}
			ctx, cancel := context.WithTimeout(c.Request.Context(), 2*time.Second)
			active, checkErr := sessions.Validate(ctx, claims.SessionID, claims.UserID)
			cancel()
			if checkErr != nil || !active {
				c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"message": "Session is no longer active"})
				return
			}
		}
		setClaims(c, claims)
		c.Next()
	}
}

// OptionalAuth validates a supplied bearer token or auth cookie when present.
func OptionalAuth(jwtSecret string) gin.HandlerFunc {
	return OptionalAuthWithSessions(jwtSecret, nil)
}

func OptionalAuthWithSessions(jwtSecret string, sessions services.SessionStore) gin.HandlerFunc {
	return func(c *gin.Context) {
		tokenString, ok := requestToken(c)
		if !ok {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"message": "Invalid authorization header format"})
			return
		}
		if tokenString == "" {
			c.Next()
			return
		}
		claims, err := services.ValidateToken(tokenString, jwtSecret)
		if err != nil || claims.UserID == 0 {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"message": "Invalid or expired token"})
			return
		}
		if claims.SessionID != "" {
			if sessions == nil {
				c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"message": "Session validation unavailable"})
				return
			}
			ctx, cancel := context.WithTimeout(c.Request.Context(), 2*time.Second)
			active, checkErr := sessions.Validate(ctx, claims.SessionID, claims.UserID)
			cancel()
			if checkErr != nil || !active {
				c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"message": "Session is no longer active"})
				return
			}
		}
		setClaims(c, claims)
		c.Next()
	}
}

func requestToken(c *gin.Context) (string, bool) {
	header := strings.TrimSpace(c.GetHeader("Authorization"))
	if header != "" {
		parts := strings.Fields(header)
		if len(parts) != 2 || !strings.EqualFold(parts[0], "Bearer") || strings.TrimSpace(parts[1]) == "" {
			return "", false
		}
		return parts[1], true
	}
	if cookie, err := c.Cookie("auth_token"); err == nil {
		return strings.TrimSpace(cookie), true
	}
	return "", true
}

func setClaims(c *gin.Context, claims *services.Claims) {
	c.Set(ContextUserIDKey, claims.UserID)
	c.Set(ContextEmailKey, claims.Email)
	c.Set(ContextSessionIDKey, claims.SessionID)
}

func GetUserID(c *gin.Context) (uint, error) {
	val, exists := c.Get(ContextUserIDKey)
	if !exists {
		return 0, errors.New("user does not exist in context")
	}
	userID, ok := val.(uint)
	if !ok || userID == 0 {
		return 0, errors.New("invalid user ID type in context")
	}
	return userID, nil
}
