package proxy

import (
	"encoding/base64"
	"io"
	"net"
	"sync"
	"time"
)

// SendFunc sends a JSON-serializable control/data message back over the WebSocket.
type SendFunc func(v interface{}) error

// StreamManager multiplexes SOCKS5 TCP connections over the agent WebSocket.
type StreamManager struct {
	mu      sync.Mutex
	streams map[string]net.Conn
	send    SendFunc
}

// NewStreamManager creates a multiplexed SOCKS5 stream manager.
func NewStreamManager(send SendFunc) *StreamManager {
	return &StreamManager{
		streams: make(map[string]net.Conn),
		send:    send,
	}
}

// Open dials the requested target address and begins streaming bytes back over WS.
func (m *StreamManager) Open(streamID, addr string) {
	go func() {
		conn, err := net.DialTimeout("tcp", addr, 10*time.Second)
		if err != nil {
			_ = m.send(map[string]interface{}{
				"type":      "socks_opened",
				"stream_id": streamID,
				"ok":        false,
				"error":     err.Error(),
			})
			return
		}

		m.mu.Lock()
		m.streams[streamID] = conn
		m.mu.Unlock()

		_ = m.send(map[string]interface{}{
			"type":      "socks_opened",
			"stream_id": streamID,
			"ok":        true,
		})

		buf := make([]byte, 16384)
		for {
			n, readErr := conn.Read(buf)
			if n > 0 {
				_ = m.send(map[string]interface{}{
					"type":      "socks_data",
					"stream_id": streamID,
					"data":      base64.StdEncoding.EncodeToString(buf[:n]),
				})
			}
			if readErr != nil {
				break
			}
		}

		m.Close(streamID)
		_ = m.send(map[string]interface{}{
			"type":      "socks_close",
			"stream_id": streamID,
		})
	}()
}

// Write forwards decoded bytes from the C2 server into the target TCP connection.
func (m *StreamManager) Write(streamID, dataB64 string) {
	m.mu.Lock()
	conn := m.streams[streamID]
	m.mu.Unlock()
	if conn == nil {
		return
	}
	raw, err := base64.StdEncoding.DecodeString(dataB64)
	if err != nil {
		return
	}
	_, _ = conn.Write(raw)
}

// Close closes and removes a single stream.
func (m *StreamManager) Close(streamID string) {
	m.mu.Lock()
	conn := m.streams[streamID]
	if conn != nil {
		delete(m.streams, streamID)
	}
	m.mu.Unlock()
	if conn != nil {
		_ = conn.Close()
	}
}

// CloseAll closes all active SOCKS5 streams.
func (m *StreamManager) CloseAll() {
	m.mu.Lock()
	conns := make([]net.Conn, 0, len(m.streams))
	for id, c := range m.streams {
		conns = append(conns, c)
		delete(m.streams, id)
	}
	m.mu.Unlock()
	for _, c := range conns {
		_ = c.Close()
	}
}

var _ = io.EOF
