package services

import (
	"testing"
	"time"
)

func TestMediaRetryDelayUsesExponentialBackoff(t *testing.T) {
	tests := []struct {
		attempt int
		want    time.Duration
	}{
		{attempt: 0, want: time.Second},
		{attempt: 1, want: time.Second},
		{attempt: 2, want: 2 * time.Second},
		{attempt: 3, want: 4 * time.Second},
		{attempt: 4, want: 8 * time.Second},
	}
	for _, tt := range tests {
		if got := MediaRetryDelay(tt.attempt); got != tt.want {
			t.Errorf("MediaRetryDelay(%d) = %s, want %s", tt.attempt, got, tt.want)
		}
	}
}

func TestMediaRetryDelayIsBounded(t *testing.T) {
	if got := MediaRetryDelay(32); got != 30*time.Minute {
		t.Fatalf("MediaRetryDelay(32) = %s, want 30m", got)
	}
}

func TestMediaJobRetryableStopsAtMaximumAttempts(t *testing.T) {
	if !MediaJobRetryable(1) || !MediaJobRetryable(2) {
		t.Fatal("first and second attempts should be retryable")
	}
	if MediaJobRetryable(MaxMediaAttempts) {
		t.Fatal("maximum attempt must be terminal")
	}
}
