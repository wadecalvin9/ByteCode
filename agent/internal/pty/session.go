package pty

import (
	"encoding/base64"
	"fmt"
	"io"
	"sync"
)

// OutputFunc is called whenever a session produces output bytes.
type OutputFunc func(sessionID string, dataB64 string)

// ExitFunc is called when a session's shell process exits unexpectedly.
type ExitFunc func(sessionID string, code int, errMsg string)

type backend interface {
	io.ReadWriteCloser
	Resize(cols, rows int) error
	Wait() (int, error)
}

// Session represents an active interactive PTY/shell session.
type Session struct {
	ID      string
	be      backend
	writeMu sync.Mutex
	once    sync.Once
	closed  bool
	mu      sync.Mutex
}

// Manager manages active streaming shell sessions for a WSClient.
type Manager struct {
	mu       sync.Mutex
	sessions map[string]*Session
	onOutput OutputFunc
	onExit   ExitFunc
}

// NewManager creates a new session manager.
func NewManager(onOutput OutputFunc, onExit ExitFunc) *Manager {
	return &Manager{
		sessions: make(map[string]*Session),
		onOutput: onOutput,
		onExit:   onExit,
	}
}

// Start spawns a new interactive shell session and streams its output.
func (m *Manager) Start(sessionID, shell string, cols, rows int) error {
	m.Close(sessionID)

	if cols <= 0 {
		cols = 100
	}
	if rows <= 0 {
		rows = 30
	}

	be, err := startBackend(shell, cols, rows)
	if err != nil {
		return err
	}

	sess := &Session{
		ID: sessionID,
		be: be,
	}

	m.mu.Lock()
	m.sessions[sessionID] = sess
	m.mu.Unlock()

	go func() {
		buf := make([]byte, 4096)
		for {
			n, readErr := be.Read(buf)
			if n > 0 && m.onOutput != nil {
				encoded := base64.StdEncoding.EncodeToString(buf[:n])
				m.onOutput(sessionID, encoded)
			}
			if readErr != nil {
				break
			}
		}

		code, waitErr := be.Wait()
		errMsg := ""
		if waitErr != nil {
			errMsg = waitErr.Error()
		}

		sess.mu.Lock()
		wasClosed := sess.closed
		sess.mu.Unlock()

		m.mu.Lock()
		if current, ok := m.sessions[sessionID]; ok && current == sess {
			delete(m.sessions, sessionID)
		}
		m.mu.Unlock()

		if !wasClosed && m.onExit != nil {
			m.onExit(sessionID, code, errMsg)
		}
	}()

	return nil
}

// Write sends decoded input bytes to the session's PTY.
func (m *Manager) Write(sessionID, dataB64 string) error {
	m.mu.Lock()
	sess := m.sessions[sessionID]
	m.mu.Unlock()
	if sess == nil {
		return fmt.Errorf("session not found")
	}

	raw, err := base64.StdEncoding.DecodeString(dataB64)
	if err != nil {
		raw = []byte(dataB64)
	}

	sess.writeMu.Lock()
	defer sess.writeMu.Unlock()
	_, err = sess.be.Write(raw)
	return err
}

// Resize updates the PTY dimensions.
func (m *Manager) Resize(sessionID string, cols, rows int) error {
	m.mu.Lock()
	sess := m.sessions[sessionID]
	m.mu.Unlock()
	if sess == nil || cols <= 0 || rows <= 0 {
		return nil
	}
	return sess.be.Resize(cols, rows)
}

// Close terminates a specific session without emitting an unexpected exit event.
func (m *Manager) Close(sessionID string) {
	m.mu.Lock()
	sess := m.sessions[sessionID]
	if sess != nil {
		delete(m.sessions, sessionID)
	}
	m.mu.Unlock()

	if sess != nil {
		sess.mu.Lock()
		sess.closed = true
		sess.mu.Unlock()
		sess.once.Do(func() {
			_ = sess.be.Close()
		})
	}
}

// CloseAll terminates all active sessions.
func (m *Manager) CloseAll() {
	m.mu.Lock()
	ids := make([]string, 0, len(m.sessions))
	for id := range m.sessions {
		ids = append(ids, id)
	}
	m.mu.Unlock()

	for _, id := range ids {
		m.Close(id)
	}
}
