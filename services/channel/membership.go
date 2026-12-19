package main

import (
    "net/http"
    "time"

    "github.com/gin-gonic/gin"
    "gorm.io/gorm"
)

// channelMembership returns the signed-in user's current channel relationship.
// It is intentionally separate from public channel data so membership state is
// never inferred from a stale client-side toggle.
func channelMembership(db *gorm.DB) gin.HandlerFunc {
    return func(c *gin.Context) {
        var ch Channel
        if err := db.First(&ch, c.Param("id")).Error; err != nil || ch.Status != ChannelActive {
            c.JSON(http.StatusNotFound, gin.H{"message": "channel not found"})
            return
        }
        uid := userID(c)
        if uid == 0 {
            c.JSON(http.StatusUnauthorized, gin.H{"message": "authentication required"})
            return
        }

        var following, subscribed, team int64
        now := time.Now().UTC()
        if err := db.Model(&ChannelMember{}).
            Where("channel_id = ? AND user_id = ? AND membership_type = ? AND status = ? AND (expires_at IS NULL OR expires_at > ?)", ch.ID, uid, MembershipFollower, "ACTIVE", now).
            Count(&following).Error; err != nil {
            c.JSON(http.StatusInternalServerError, gin.H{"message": "failed to load channel membership"})
            return
        }
        if err := db.Model(&ChannelMember{}).
            Where("channel_id = ? AND user_id = ? AND membership_type = ? AND status = ? AND (expires_at IS NULL OR expires_at > ?)", ch.ID, uid, MembershipSubscriber, "ACTIVE", now).
            Count(&subscribed).Error; err != nil {
            c.JSON(http.StatusInternalServerError, gin.H{"message": "failed to load channel membership"})
            return
        }
        if err := db.Model(&ChannelTeamMember{}).
            Where("channel_id = ? AND user_id = ? AND status = ?", ch.ID, uid, "ACTIVE").
            Count(&team).Error; err != nil {
            c.JSON(http.StatusInternalServerError, gin.H{"message": "failed to load channel membership"})
            return
        }
        if team == 0 {
            if err := db.Model(&ChannelMember{}).
                Where("channel_id = ? AND user_id = ? AND membership_type = ? AND status = ? AND (expires_at IS NULL OR expires_at > ?)", ch.ID, uid, MembershipTeam, "ACTIVE", now).
                Count(&team).Error; err != nil {
                c.JSON(http.StatusInternalServerError, gin.H{"message": "failed to load channel membership"})
                return
            }
        }
        c.JSON(http.StatusOK, gin.H{
            "channelId": ch.ID,
            "isOwner": ch.OwnerID == uid,
            "isTeamMember": team > 0,
            "following": following > 0,
            "subscribed": subscribed > 0,
        })
    }
}
