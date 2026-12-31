package handler

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/vpsmanager/backend/internal/config"
	"github.com/vpsmanager/backend/internal/server"
	mw "github.com/vpsmanager/backend/internal/server/middleware"
	"github.com/vpsmanager/backend/internal/service"
	"github.com/vpsmanager/backend/internal/usage"
)

// execRequest is the JSON body for command execution.
type execRequest struct {
	Command           string `json:"command"`
	Timeout           int    `json:"timeout"`
	OutputStreamLimit int64  `json:"output_stream_limit"`
}

// ExecOptions configures the timeout resolution for the Exec route. The
// effective timeout is request -> Default -> Max.
type ExecOptions struct {
	DefaultTimeoutSeconds int
	MaxTimeoutSeconds     int
}

// ExecHandler exposes the command execution endpoint.
type ExecHandler struct {
	runtimeConfig *config.Runtime
	sshSvc        *service.SSHService
	defaultSecs   int
	maxSecs       int
}

// NewExecHandler creates an ExecHandler with the given SSH service. Without
// options it falls back to the historical 30s default / 300s cap.
func NewExecHandler(sshSvc *service.SSHService, opts ...ExecOptions) *ExecHandler {
	h := &ExecHandler{sshSvc: sshSvc, defaultSecs: 30, maxSecs: 300}
	for _, o := range opts {
		if o.DefaultTimeoutSeconds > 0 {
			h.defaultSecs = o.DefaultTimeoutSeconds
		}
		if o.MaxTimeoutSeconds > 0 {
			h.maxSecs = o.MaxTimeoutSeconds
		}
	}
	h.maxSecs = min(h.maxSecs, 300)
	h.defaultSecs = min(h.defaultSecs, h.maxSecs)
	return h
}

// Execute handles POST /api/v1/servers/{id}/exec.
func (h *ExecHandler) Execute(w http.ResponseWriter, r *http.Request) {
	started := time.Now()
	op := usage.FromContext(r.Context())
	id, err := parseIDParam(r)
	if err != nil {
		server.WriteError(w, r, server.NewAppError(http.StatusBadRequest, server.ReasonInvalidServerID))
		return
	}
	op.SetResource("server", &id, "", &id)

	claims := mw.GetUserClaims(r.Context())
	if !mw.CheckServerAccess(claims, id) {
		op.SetResult("rejected", server.ReasonAPIKeyServerDenied)
		server.WriteError(w, r, server.NewAppError(http.StatusForbidden, server.ReasonAPIKeyServerDenied))
		return
	}

	var req execRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.OutputStreamLimit < 0 {
		server.WriteError(w, r, server.NewAppError(http.StatusBadRequest, server.ReasonInvalidRequest))
		return
	}

	if req.Command == "" {
		server.WriteError(w, r, server.NewAppError(http.StatusBadRequest, server.ReasonCommandRequired))
		return
	}

	defaultSecs, maxSecs := h.defaultSecs, h.maxSecs
	if h.runtimeConfig != nil {
		c := h.runtimeConfig.Current()
		defaultSecs, maxSecs = c.ExecTimeout, c.ExecTimeoutMax
	}
	timeout := req.Timeout
	if timeout <= 0 {
		timeout = defaultSecs
	}
	if timeout > maxSecs {
		timeout = maxSecs
	}
	op.SetMetadata("timeout_seconds", timeout)
	op.Begin()

	ctx, cancel := context.WithDeadlineCause(r.Context(), started.Add(time.Duration(timeout)*time.Second), server.ErrSSHTimeout)
	defer cancel()
	result, err := h.sshSvc.ExecWithStreamLimit(ctx, id, req.Command, time.Duration(timeout)*time.Second, req.OutputStreamLimit)
	if err != nil {
		if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
			op.SetResult("cancelled", "client_cancelled")
		} else {
			reason := server.ReasonSSHConnection
			var appErr *server.AppError
			if errors.As(err, &appErr) {
				reason = appErr.Reason
			}
			op.SetResult("failed", reason)
		}
		server.WriteError(w, r, err)
		return
	}
	op.SetExecResult(&result.ExitCode)
	if result.ExitCode != 0 {
		op.SetResult("failed", "ssh_nonzero_exit")
	} else {
		op.SetResult("succeeded", "")
	}

	server.WriteJSON(w, http.StatusOK, result)
}

// SetRuntimeConfig is wired before serving requests.
func (h *ExecHandler) SetRuntimeConfig(runtime *config.Runtime) { h.runtimeConfig = runtime }
