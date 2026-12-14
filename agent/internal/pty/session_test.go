package pty

import (
	"encoding/base64"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestManagerInteractiveEcho(t *testing.T) {
	var mu sync.Mutex
	var out strings.Builder
	exited := make(chan int, 1)

	mgr := NewManager(
		func(sessionID, dataB64 string) {
			raw, err := base64.StdEncoding.DecodeString(dataB64)
			if err != nil {
				return
			}
			mu.Lock()
			out.Write(raw)
			mu.Unlock()
		},
		func(sessionID string, code int, errMsg string) {
			exited <- code
		},
	)

	if err := mgr.Start("test-1", "cmd", 100, 30); err != nil {
		t.Fatalf("Start failed: %v", err)
	}
	defer mgr.CloseAll()

	// Give cmd.exe a moment to initialize prompt, then send echo
	time.Sleep(300 * time.Millisecond)
	cmd := base64.StdEncoding.EncodeToString([]byte("echo CONPTY_WORKS\r"))
	if err := mgr.Write("test-1", cmd); err != nil {
		t.Fatalf("Write failed: %v", err)
	}

	deadline := time.Now().Add(4 * time.Second)
	for time.Now().Before(deadline) {
		mu.Lock()
		got := out.String()
		mu.Unlock()
		if strings.Contains(got, "CONPTY_WORKS") {
			return
		}
		select {
		case code := <-exited:
			t.Fatalf("shell exited unexpectedly with code %d; output=%q", code, got)
		default:
			time.Sleep(50 * time.Millisecond)
		}
	}

	mu.Lock()
	got := out.String()
	mu.Unlock()
	t.Fatalf("timed out waiting for CONPTY_WORKS; output=%q", got)
}
