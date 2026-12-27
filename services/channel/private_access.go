package main

import (
	"context"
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
func optionalAuth(secret string, stores ...sessionValidator) gin.HandlerFunc {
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
		if err != nil || !parsed.Valid || claims.UserID == 0 || claims.Subject != strconv.FormatUint(claims.UserID, 10) {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"message": "Invalid or expired token"})
			return
		}
		var sessions sessionValidator
		if len(stores) > 0 { sessions = stores[0] }
		ctx, cancel := context.WithTimeout(c.Request.Context(), 2*time.Second)
		defer cancel()
		valid, sessionErr := validateUserSession(ctx, sessions, claims.SessionID, strconv.FormatUint(claims.UserID, 10), claims.RegisteredClaims)
		if sessionErr != nil { c.AbortWithStatusJSON(http.StatusServiceUnavailable, gin.H{"message":"session validation temporarily unavailable"}); return }
		if !valid { c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"message":"session revoked or invalid"}); return }
		c.Set("userId", claims.UserID)
		c.Set("email", claims.Email)
		c.Next()
	}
}

// privateChannelAccess grants private channel reads only to the owner and
// active team members. Followers and subscribers cannot self-grant access.
func privateChannelAccess(db *gorm.DB, c *gin.Context, ch Channel) bool {
	uid := userID(c)
	if uid == 0 {
		return false
	}
	if ch.OwnerID == uid {
		return privateChannelReadAllowed(ch.OwnerID, uid, false)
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
	if err := db.Model(&ChannelMember{}).
		Where("channel_id = ? AND user_id = ? AND status = ? AND membership_type = ? AND (expires_at IS NULL OR expires_at > ?)",
			ch.ID, uid, "ACTIVE", MembershipTeam, time.Now().UTC()).
		Count(&membershipCount).Error; err != nil {
		c.AbortWithStatusJSON(http.StatusInternalServerError, gin.H{"message": "failed to verify channel membership"})
		return false
	}
	return privateChannelReadAllowed(ch.OwnerID, uid, teamCount > 0 || membershipCount > 0)
}

// privateChannelReadAllowed is the policy predicate shared by the middleware
// and its unit tests.
func privateChannelReadAllowed(ownerID, requestUserID uint64, isActiveTeamMember bool) bool {
	return requestUserID != 0 && (ownerID == requestUserID || isActiveTeamMember)
}

// privateMediaAccess also permits an active subscriber to view subscriber-only
// media on a channel they can otherwise access.
func privateMediaAccess(db *gorm.DB, c *gin.Context, ch Channel) bool {
	uid := userID(c)
	if uid == 0 {
		return false
	}
	if ch.OwnerID == uid {
		return true
	}
	var teamCount int64
	if err := db.Model(&ChannelTeamMember{}).Where("channel_id = ? AND user_id = ? AND status = ?", ch.ID, uid, "ACTIVE").Count(&teamCount).Error; err != nil {
		c.AbortWithStatusJSON(http.StatusInternalServerError, gin.H{"message": "failed to verify channel access"})
		return false
	}
	if teamCount > 0 {
		return true
	}
	var memberTeamCount int64
	if err := db.Model(&ChannelMember{}).Where("channel_id = ? AND user_id = ? AND membership_type = ? AND status = ?", ch.ID, uid, MembershipTeam, "ACTIVE").Count(&memberTeamCount).Error; err != nil {
		c.AbortWithStatusJSON(http.StatusInternalServerError, gin.H{"message": "failed to verify channel membership"})
		return false
	}
	if memberTeamCount > 0 {
		return true
	}
	var subscriberCount int64
	if err := db.Model(&ChannelMember{}).Where("channel_id = ? AND user_id = ? AND membership_type = ? AND status = ? AND (expires_at IS NULL OR expires_at > ?)", ch.ID, uid, MembershipSubscriber, "ACTIVE", time.Now().UTC()).Count(&subscriberCount).Error; err != nil {
		c.AbortWithStatusJSON(http.StatusInternalServerError, gin.H{"message": "failed to verify subscriber entitlement"})
		return false
	}
	return subscriberCount > 0
}

// channelReadAccess hides private and inactive channels from users without
// owner/team membership, returning 404 to avoid confirming that a private channel exists.
func channelReadAccess(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		// Internal service endpoints authenticate independently with a service key.
		if strings.HasPrefix(c.FullPath(), "/v1/internal/") || strings.HasSuffix(c.FullPath(), "/team/invitations/:invitationId/accept") {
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
