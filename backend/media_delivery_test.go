package main

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"notell/services"
)

type mediaDeliveryTestStorage struct {
	exists bool
	existsErr error
	openErr error
}

func (s mediaDeliveryTestStorage) Put(_ context.Context, _, _, _ string) error { return nil }
func (s mediaDeliveryTestStorage) Delete(_ context.Context, _ string) error { return nil }
func (s mediaDeliveryTestStorage) Exists(_ context.Context, _ string) (bool, error) {
	return s.exists, s.existsErr
}
func (s mediaDeliveryTestStorage) Open(_ context.Context, _, _ string) (io.ReadCloser, string, int64, string, error) {
	if s.openErr != nil { return nil, "", 0, "", s.openErr }
	return io.NopCloser(strings.NewReader("media")), "video/mp4", 5, "", nil
}

func TestServeMediaReportsStorageFailuresAccurately(t *testing.T) {
	gin.SetMode(gin.TestMode)
	tests := []struct {
		name string
		storage mediaDeliveryTestStorage
		wantStatus int
	}{
		{name: "availability backend failure is 502", storage: mediaDeliveryTestStorage{existsErr: errors.New("B2 unavailable")}, wantStatus: http.StatusBadGateway},
		{name: "open backend failure is 502", storage: mediaDeliveryTestStorage{exists: true, openErr: errors.New("B2 read denied")}, wantStatus: http.StatusBadGateway},
		{name: "missing object is 404", storage: mediaDeliveryTestStorage{exists: true, openErr: services.ErrMediaObjectNotFound}, wantStatus: http.StatusNotFound},
		{name: "invalid range is 416", storage: mediaDeliveryTestStorage{exists: true, openErr: services.ErrInvalidMediaRange}, wantStatus: http.StatusRequestedRangeNotSatisfiable},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			router := gin.New()
			router.GET("/uploads/:filename", serveMedia(tt.storage, func(_ context.Context, _ string, _ uint) (bool, bool, error) {
				return true, false, nil
			}))
			req := httptest.NewRequest(http.MethodGet, "/uploads/sample.mp4", nil)
			if tt.wantStatus == http.StatusRequestedRangeNotSatisfiable { req.Header.Set("Range", "bytes=bad") }
			res := httptest.NewRecorder()
			router.ServeHTTP(res, req)
			if res.Code != tt.wantStatus {
				t.Fatalf("status = %d, want %d; body=%s", res.Code, tt.wantStatus, res.Body.String())
			}
		})
	}
}
