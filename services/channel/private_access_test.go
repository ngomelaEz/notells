package main

import "testing"

func TestPrivateChannelReadAllowed(t *testing.T) {
	tests := []struct {
		name       string
		ownerID    uint64
		userID     uint64
		teamMember bool
		want       bool
	}{
		{name: "owner can read", ownerID: 10, userID: 10, want: true},
		{name: "active team member can read", ownerID: 10, userID: 20, teamMember: true, want: true},
		{name: "follower cannot read", ownerID: 10, userID: 20, want: false},
		{name: "subscriber cannot self-grant private access", ownerID: 10, userID: 20, want: false},
		{name: "anonymous cannot read", ownerID: 10, userID: 0, want: false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := privateChannelReadAllowed(tt.ownerID, tt.userID, tt.teamMember); got != tt.want {
				t.Fatalf("privateChannelReadAllowed() = %v, want %v", got, tt.want)
			}
		})
	}
}
