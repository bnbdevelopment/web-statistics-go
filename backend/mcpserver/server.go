package mcpserver

import (
	"context"
	"crypto/subtle"
	"errors"
	"net/http"
	"os"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

type analytics struct {
	db      *gorm.DB
	sites   []string
	slots   chan struct{}
	mu      sync.RWMutex
	reports map[string]weeklyReport
}

type Handler struct {
	http.Handler
	analytics *analytics
}

// FromEnv returns a nil handler when MCP is disabled or misconfigured.
func FromEnv(db *gorm.DB) (*Handler, error) {
	raw := os.Getenv("MCP_ENABLED")
	if raw == "" {
		return nil, nil
	}
	enabled, err := strconv.ParseBool(raw)
	if err != nil {
		return nil, errors.New("invalid MCP_ENABLED")
	}
	if !enabled {
		return nil, nil
	}
	token := os.Getenv("MCP_TOKEN")
	if len(token) < 32 || strings.ContainsAny(token, " \r\n\t") {
		return nil, errors.New("missing or invalid MCP_TOKEN")
	}
	var sites []string
	for _, item := range strings.Split(os.Getenv("MCP_ALLOWED_SITES"), ",") {
		site := strings.TrimSpace(item)
		if site == "" || len(site) > 255 || strings.ContainsAny(site, "* \r\n\t") {
			return nil, errors.New("missing or invalid MCP_ALLOWED_SITES")
		}
		if !slices.Contains(sites, site) {
			sites = append(sites, site)
		}
	}
	if db != nil {
		db = db.Session(&gorm.Session{Logger: logger.Default.LogMode(logger.Silent)})
	}
	a := &analytics{db: db, sites: sites, slots: make(chan struct{}, 4), reports: make(map[string]weeklyReport)}
	server := a.server()
	transport := mcp.NewStreamableHTTPHandler(func(*http.Request) *mcp.Server { return server }, &mcp.StreamableHTTPOptions{
		Stateless: true, JSONResponse: true, MaxRequestBodyBytes: 64 << 10, PropagateRequestCancellation: true,
	})
	expected := []byte("Bearer " + token)
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		if len(r.Header.Values("Origin")) != 0 {
			http.Error(w, "Forbidden", http.StatusForbidden)
			return
		}
		auth := r.Header.Values("Authorization")
		if len(auth) != 1 || subtle.ConstantTimeCompare([]byte(auth[0]), expected) != 1 {
			w.Header().Set("WWW-Authenticate", `Bearer realm="web-statistics"`)
			http.Error(w, "Unauthorized", http.StatusUnauthorized)
			return
		}
		transport.ServeHTTP(w, r)
	})
	return &Handler{handler, a}, nil
}

func addTool[In, Out any](s *mcp.Server, a *analytics, name, description string, run func(context.Context, In) (Out, error)) {
	sTool := &mcp.Tool{Name: name, Description: description, Annotations: &mcp.ToolAnnotations{ReadOnlyHint: true, OpenWorldHint: new(false)}}
	mcp.AddTool(s, sTool, func(ctx context.Context, _ *mcp.CallToolRequest, in In) (*mcp.CallToolResult, Out, error) {
		select {
		case a.slots <- struct{}{}:
			defer func() { <-a.slots }()
		default:
			var zero Out
			return nil, zero, errors.New("server busy, retry later")
		}
		ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
		defer cancel()
		result, err := run(ctx, in)
		return nil, result, err
	})
}
