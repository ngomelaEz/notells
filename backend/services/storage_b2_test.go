package services

import (
	"bytes"
	"context"
	"errors"
	"io"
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

func TestVerifyB2ObjectReadable(t *testing.T) {
	tests := []struct {
		name string
		open func(context.Context) (io.ReadCloser, error)
		wantErr bool
	}{
		{name: "readable object", open: func(context.Context) (io.ReadCloser, error) {
			return io.NopCloser(bytes.NewReader([]byte{0x42})), nil
		}},
		{name: "empty object body", open: func(context.Context) (io.ReadCloser, error) {
			return io.NopCloser(bytes.NewReader(nil)), nil
		}, wantErr: true},
		{name: "read denied", open: func(context.Context) (io.ReadCloser, error) {
			return nil, errors.New("access denied")
		}, wantErr: true},
		{name: "nil body", open: func(context.Context) (io.ReadCloser, error) {
			return nil, nil
		}, wantErr: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := verifyB2ObjectReadable(context.Background(), tt.open)
			if (err != nil) != tt.wantErr {
				t.Fatalf("verifyB2ObjectReadable() error = %v, wantErr %v", err, tt.wantErr)
			}
		})
	}
}
