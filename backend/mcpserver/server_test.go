package mcpserver

import (
	"context"
	"testing"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func TestBusyServerRejectsAndRecovers(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	a := &analytics{sites: []string{"example.hu"}, slots: make(chan struct{}, 1)}
	serverTransport, clientTransport := mcp.NewInMemoryTransports()
	srv, err := a.server().Connect(ctx, serverTransport, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer srv.Close()
	client := mcp.NewClient(&mcp.Implementation{Name: "stats-test", Version: "1"}, nil)
	session, err := client.Connect(ctx, clientTransport, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer session.Close()
	params := &mcp.CallToolParams{Name: "list_sites", Arguments: map[string]any{}}
	a.slots <- struct{}{}
	result, err := session.CallTool(ctx, params)
	if err != nil || !result.IsError {
		t.Fatalf("expected overload error, got %v, %v", result, err)
	}
	<-a.slots
	for range 2 {
		result, err = session.CallTool(ctx, params)
		if err != nil || result.IsError {
			t.Fatalf("slot did not become available: %v, %v", result, err)
		}
	}
}
