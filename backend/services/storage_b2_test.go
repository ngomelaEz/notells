package services

import (
	"testing"

	"github.com/aws/aws-sdk-go-v2/aws"
)

func TestValidateB2ObjectSize(t *testing.T) {
	tests := []struct {
		name string
		expected int64
		actual *int64
		wantErr bool
	}{
		{name: "matching size", expected: 1024, actual: aws.Int64(1024)},
		{name: "mismatched size", expected: 1024, actual: aws.Int64(1023), wantErr: true},
		{name: "missing size", expected: 1024, actual: nil, wantErr: true},
		{name: "empty object", expected: 0, actual: aws.Int64(0)},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := validateB2ObjectSize(tt.expected, tt.actual)
			if (err != nil) != tt.wantErr {
				t.Fatalf("validateB2ObjectSize() error = %v, wantErr %v", err, tt.wantErr)
			}
		})
	}
}
