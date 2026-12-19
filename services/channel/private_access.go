package main

import (
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	"gorm.io/gorm"
)

// optionalAuth authenticates a request when credentials are supplied while
// preserving anonymous access to public channels.
func optionalAuth(secret string) gin.HandlerFunc {
	return func(c *gin.Context) {
		token := ""
		if header := strings.TrimSpace(c.GetHeader("Authorization")); header != "" {
			parts := strings.Fields(header)
			if len(parts) != 2 || !strings.EqualFold(parts[0], "Bearer") {
				c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"message": "Invalid authorization header format"})
				return
			}
			token = parts[1]
		}
		if token == "" {
			token, _ = c.Cookie("auth_token")
		}
		if token == "" {
			c.Next()
			return
		}

		claims := &Claims{}
		parsed, err := jwt.ParseWithClaims(token, claims, func(t *jwt.Token) (any, error) {
			if t.Method != jwt.SigningMethodHS256 {
				return nil, jwt.ErrSignatureInvalid
			}
			return []byte(secret), nil
		}, jwt.WithIssuer("notell-api"))
		if err != nil || !parsed.Valid || claims.UserID == 0 {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"message": "Invalid or expired token"})
			return
		}
		c.Set("userId", claims.UserID)
		c.Set("email", claims.Email)
		c.Next()
	}
}

// privateChannelAccess grants private channel reads only to the owner,
// active team members, or active subscribers. Followers alone do not qualify.
func privateChannelAccess(db *gorm.DB, c *gin.Context, ch Channel) bool {
	uid := userID(c)
	if uid == 0 {
		return false
	}
	if ch.OwnerID == uid {
		return true
	}

	var teamCount int64
	if err := db.Model(&ChannelTeamMember{}).
		Where("channel_id = ? AND user_id = ? AND status = ?", ch.ID, uid, "ACTIVE").
		Count(&teamCount).Error; err != nil {
		c.AbortWithStatusJSON(http.StatusInternalServerError, gin.H{"message": "failed to verify channel access"})
		return false
	}
	if teamCount > 0 {
		return true
	}

	var membershipCount int64
	now := time.Now().UTC()
	if err := db.Model(&ChannelMember{}).
		Where("channel_id = ? AND user_id = ? AND status = ? AND membership_type IN ? AND (expires_at IS NULL OR expires_at > ?)",
			ch.ID, uid, "ACTIVE", []MembershipType{MembershipTeam, MembershipSubscriber}, now).
		Count(&membershipCount).Error; err != nil {
		c.AbortWithStatusJSON(http.StatusInternalServerError, gin.H{"message": "failed to verify channel membership"})
		return false
	}
	return membershipCount > 0
}

// channelReadAccess hides private and inactive channels from users without
// membership, returning 404 to avoid confirming that a private channel exists.
func channelReadAccess(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		// Internal service endpoints authenticate independently with a service key.
		if strings.HasPrefix(c.FullPath(), "/v1/internal/") {
			c.Next()
			return
		}
		rawID := strings.TrimSpace(c.Param("id"))
		if rawID == "" {
			c.Next()
			return
		}
		id, err := strconv.ParseUint(rawID, 10, 64)
		if err != nil || id == 0 {
			c.AbortWithStatusJSON(http.StatusBadRequest, gin.H{"message": "invalid channel id"})
			return
		}
		var ch Channel
		if err := db.First(&ch, id).Error; err != nil {
			if err == gorm.ErrRecordNotFound {
				c.AbortWithStatusJSON(http.StatusNotFound, gin.H{"message": "channel not found"})
				return
			}
			c.AbortWithStatusJSON(http.StatusInternalServerError, gin.H{"message": "failed to load channel"})
			return
		}
		if ch.Status != ChannelActive {
			c.AbortWithStatusJSON(http.StatusNotFound, gin.H{"message": "channel not found"})
			return
		}
		if ch.Type == ChannelPublic {
			c.Next()
			return
		}
		if ch.Type != ChannelPrivate {
			c.AbortWithStatusJSON(http.StatusNotFound, gin.H{"message": "channel not found"})
			return
		}
		if !privateChannelAccess(db, c, ch) {
			if !c.IsAborted() {
				c.AbortWithStatusJSON(http.StatusNotFound, gin.H{"message": "channel not found"})
			}
			return
		}
		c.Next()
	}
}
