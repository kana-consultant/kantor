package middleware

import (
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestIsBodyTooLargeError_WithMaxBytesError(t *testing.T) {
	err := &http.MaxBytesError{Limit: 1024}
	if !IsBodyTooLargeError(err) {
		t.Fatal("expected max bytes error to be detected")
	}
}

func TestIsBodyTooLargeError_WithGenericError(t *testing.T) {
	if IsBodyTooLargeError(errors.New("invalid multipart")) {
		t.Fatal("did not expect generic multipart error to be treated as body too large")
	}
}

func TestMaxBodySizeByPath(t *testing.T) {
	handler := MaxBodySizeByPath(4, map[string]int64{"/big": 8})(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if _, err := io.ReadAll(r.Body); err != nil {
			WriteBodyTooLargeError(w)
		}
	}))
	for _, test := range []struct {
		path, body string
		want       int
	}{
		{"/any", "1234", http.StatusOK},
		{"/any", "12345", http.StatusRequestEntityTooLarge},
		{"/big", "12345678", http.StatusOK},
		{"/big", "123456789", http.StatusRequestEntityTooLarge},
		{"/big/other", "12345", http.StatusRequestEntityTooLarge},
	} {
		recorder := httptest.NewRecorder()
		handler.ServeHTTP(recorder, httptest.NewRequest(http.MethodPost, test.path, strings.NewReader(test.body)))
		if recorder.Code != test.want {
			t.Errorf("%s with %d bytes = %d, want %d", test.path, len(test.body), recorder.Code, test.want)
		}
	}
}
