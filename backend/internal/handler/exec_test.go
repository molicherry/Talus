package handler

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
)

func TestExecRejectsInvalidOutputStreamLimitBeforeSSH(t *testing.T) {
	router := chi.NewRouter()
	router.Post("/api/v1/servers/{id}/exec", NewExecHandler(nil).Execute)
	for _, value := range []string{"-1", "0.5", `"200"`, "9223372036854775808"} {
		body := `{"command":"whoami","output_stream_limit":` + value + `}`
		req := httptest.NewRequest(http.MethodPost, "/api/v1/servers/7/exec", strings.NewReader(body))
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		if w.Code != http.StatusBadRequest || !strings.Contains(w.Body.String(), `"reason":"invalid_request"`) {
			t.Fatalf("limit %s: status %d, body %s", value, w.Code, w.Body)
		}
	}
}

func TestExecHandlerOptionsCannotRaiseHardTimeoutCap(t *testing.T) {
	h := NewExecHandler(nil, ExecOptions{DefaultTimeoutSeconds: 600, MaxTimeoutSeconds: 900})
	if h.defaultSecs != 300 || h.maxSecs != 300 {
		t.Fatalf("timeout caps = %d/%d, want 300/300", h.defaultSecs, h.maxSecs)
	}
	reduced := NewExecHandler(nil, ExecOptions{DefaultTimeoutSeconds: 10, MaxTimeoutSeconds: 20})
	if reduced.defaultSecs != 10 || reduced.maxSecs != 20 {
		t.Fatalf("reduced caps = %d/%d", reduced.defaultSecs, reduced.maxSecs)
	}
}
