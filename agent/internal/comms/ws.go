package comms

import (
	"encoding/json"
	"fmt"
	"log"
	"os"
	"strings"
	"sync"
	"time"

	"bytecode-agent/internal/config"
	"bytecode-agent/internal/crypto"
	"bytecode-agent/internal/proxy"
	"bytecode-agent/internal/pty"
	"github.com/gorilla/websocket"
)

const wsReadWait = 60 * time.Second

// WSMessage represents a message received over WebSocket
type WSMessage struct {
	Type      string       `json:"type"`
	Payload   *TaskPayload `json:"payload,omitempty"`
	SessionID string       `json:"session_id,omitempty"`
	StreamID  string       `json:"stream_id,omitempty"`
	Addr      string       `json:"addr,omitempty"`
	Data      string       `json:"data,omitempty"`
	Shell     string       `json:"shell,omitempty"`
	Cols      int          `json:"cols,omitempty"`
	Rows      int          `json:"rows,omitempty"`
}

// WSClient handles the WebSocket connection to the server
type WSClient struct {
	Config       *config.Config
	AgentID      string
	APIKey       string
	Conn         *websocket.Conn
	TaskChan     chan *TaskPayload
	PtyManager   *pty.Manager
	SocksManager *proxy.StreamManager
	writeMu      sync.Mutex
}

// NewWSClient creates a new WebSocket client
func NewWSClient(cfg *config.Config, agentID, apiKey string) *WSClient {
	client := &WSClient{
		Config:   cfg,
		AgentID:  agentID,
		APIKey:   apiKey,
		TaskChan: make(chan *TaskPayload, 10),
	}

	client.PtyManager = pty.NewManager(
		func(sessionID, dataB64 string) {
			_ = client.SendJSON(map[string]interface{}{
				"type":       "pty_output",
				"session_id": sessionID,
				"data":       dataB64,
			})
		},
		func(sessionID string, code int, errMsg string) {
			_ = client.SendJSON(map[string]interface{}{
				"type":       "pty_exit",
				"session_id": sessionID,
				"code":       code,
				"error":      errMsg,
			})
		},
	)

	client.SocksManager = proxy.NewStreamManager(func(v interface{}) error {
		return client.SendJSON(v)
	})

	return client
}

// SendJSON safely writes a JSON message over the WebSocket connection (encrypted when PSK is configured).
func (w *WSClient) SendJSON(v interface{}) error {
	w.writeMu.Lock()
	defer w.writeMu.Unlock()
	if w.Conn == nil {
		return fmt.Errorf("websocket not connected")
	}
	raw, err := json.Marshal(v)
	if err != nil {
		return err
	}
	encKey := w.Config.GetEncryptionKey()
	if len(encKey) > 0 {
		enc, err := crypto.Encrypt(raw, encKey)
		if err != nil {
			return err
		}
		return w.Conn.WriteMessage(websocket.BinaryMessage, enc)
	}
	return w.Conn.WriteMessage(websocket.TextMessage, raw)
}

// Connect establishes the WebSocket connection
func (w *WSClient) Connect() error {
	serverURL := w.Config.GetServerURL()
	wsURLStr := strings.Replace(serverURL, "http", "ws", 1) + "/ws/agent"
	encFlag := "0"
	if len(w.Config.GetEncryptionKey()) > 0 {
		encFlag = "1"
	}

	fullURL := fmt.Sprintf("%s?id=%s&key=%s&enc=%s", wsURLStr, w.AgentID, w.APIKey, encFlag)

	log.Printf("[WS] Connecting to %s\n", wsURLStr)

	conn, _, err := websocket.DefaultDialer.Dial(fullURL, nil)
	if err != nil {
		return err
	}

	_ = conn.SetReadDeadline(time.Now().Add(wsReadWait))
	conn.SetPingHandler(func(appData string) error {
		_ = conn.SetReadDeadline(time.Now().Add(wsReadWait))
		w.writeMu.Lock()
		defer w.writeMu.Unlock()
		return conn.WriteControl(websocket.PongMessage, []byte(appData), time.Now().Add(5*time.Second))
	})
	conn.SetPongHandler(func(string) error {
		return conn.SetReadDeadline(time.Now().Add(wsReadWait))
	})

	w.Conn = conn
	go w.readLoop()
	return nil
}

func (w *WSClient) readLoop() {
	defer func() {
		w.PtyManager.CloseAll()
		w.SocksManager.CloseAll()
		w.writeMu.Lock()
		if w.Conn != nil {
			w.Conn.Close()
			w.Conn = nil
		}
		w.writeMu.Unlock()
		log.Println("[WS] Connection closed")
	}()

	for {
		msgType, message, err := w.Conn.ReadMessage()
		if err != nil {
			log.Printf("[WS] Read error: %v\n", err)
			return
		}
		_ = w.Conn.SetReadDeadline(time.Now().Add(wsReadWait))

		if msgType == websocket.BinaryMessage {
			if encKey := w.Config.GetEncryptionKey(); len(encKey) > 0 {
				decrypted, err := crypto.Decrypt(message, encKey)
				if err != nil {
					log.Printf("[WS] Decryption error: %v\n", err)
					continue
				}
				message = decrypted
			}
		}

		var msg WSMessage
		if err := json.Unmarshal(message, &msg); err != nil {
			log.Printf("[WS] Failed to unmarshal message: %v\n", err)
			continue
		}

		switch msg.Type {
		case "ping":
			// Just a keep-alive
		case "task":
			if msg.Payload != nil {
				log.Printf("[WS] Received task: %s\n", msg.Payload.ID[:8])
				w.TaskChan <- msg.Payload
			}
		case "pty_start":
			if msg.SessionID != "" {
				if err := w.PtyManager.Start(msg.SessionID, msg.Shell, msg.Cols, msg.Rows); err != nil {
					_ = w.SendJSON(map[string]interface{}{
						"type":       "pty_exit",
						"session_id": msg.SessionID,
						"code":       -1,
						"error":      err.Error(),
					})
				}
			}
		case "pty_input":
			if msg.SessionID != "" && msg.Data != "" {
				_ = w.PtyManager.Write(msg.SessionID, msg.Data)
			}
		case "pty_resize":
			if msg.SessionID != "" {
				_ = w.PtyManager.Resize(msg.SessionID, msg.Cols, msg.Rows)
			}
		case "pty_close":
			if msg.SessionID != "" {
				w.PtyManager.Close(msg.SessionID)
			}
		case "socks_open":
			if msg.StreamID != "" && msg.Addr != "" {
				w.SocksManager.Open(msg.StreamID, msg.Addr)
			}
		case "socks_data":
			if msg.StreamID != "" && msg.Data != "" {
				w.SocksManager.Write(msg.StreamID, msg.Data)
			}
		case "socks_close":
			if msg.StreamID != "" {
				w.SocksManager.Close(msg.StreamID)
			}
		case "terminate":
			log.Println("[WS] Termination command received from server. Exiting...")
			w.PtyManager.CloseAll()
			os.Exit(0)
		default:
			log.Printf("[WS] Unknown message type: %s\n", msg.Type)
		}
	}
}

// Reconnect attempts to reconnect to the server with backoff
func (w *WSClient) Reconnect() {
	backoff := 5 * time.Second
	for {
		err := w.Connect()
		if err == nil {
			log.Println("[WS] Reconnected successfully")
			return
		}
		log.Printf("[WS] Reconnect failed: %v. Retrying in %v...\n", err, backoff)
		time.Sleep(backoff)

		if backoff < 1*time.Minute {
			backoff *= 2
		}
	}
}
