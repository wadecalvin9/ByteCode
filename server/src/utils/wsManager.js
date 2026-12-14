const { WebSocketServer } = require('ws');
const url = require('url');
const crypto = require('crypto');
const { verifyJwtToken } = require('../middleware/auth');
const { db } = require('../config/db');

class WebSocketManager {
  constructor() {
    this.agentWss = null;
    this.operatorWss = null;
    this.clients = new Map();          // AgentID -> WebSocket
    this.operatorSessions = new Map(); // SessionID -> { ws, agentId }
  }

  initialize(server) {
    this.agentWss = new WebSocketServer({ noServer: true });
    this.operatorWss = new WebSocketServer({ noServer: true });

    server.on('upgrade', (request, socket, head) => {
      const pathname = url.parse(request.url).pathname;

      if (pathname === '/ws/agent') {
        this.agentWss.handleUpgrade(request, socket, head, (ws) => {
          this.agentWss.emit('connection', ws, request);
        });
      } else if (pathname === '/ws/operator') {
        this.operatorWss.handleUpgrade(request, socket, head, (ws) => {
          this.operatorWss.emit('connection', ws, request);
        });
      } else {
        socket.destroy();
      }
    });

    this.agentWss.on('connection', (ws, request) => {
      const query = url.parse(request.url, true).query;
      const agentId = query.id;
      const apiKey = query.key;

      if (!agentId || !apiKey) {
        console.log('[WS] Rejected: Missing ID or API Key');
        ws.close(1008, 'Authentication required');
        return;
      }

      const agent = db.prepare('SELECT id, api_key, status FROM agents WHERE id = ?').get(agentId);
      if (!agent || agent.api_key !== apiKey || agent.status === 'killed') {
        console.log(`[WS] Rejected: Invalid credentials or terminated agent (${agentId})`);
        ws.close(1008, 'Invalid credentials');
        return;
      }

      console.log(`[WS] Agent connected: ${agentId}`);
      this.clients.set(agentId, ws);
      this.broadcastAgentStatus(agentId, true);
      this.broadcastEvent('agent_ws', { agentId, online: true });

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString());
          if ((msg.type === 'pty_output' || msg.type === 'pty_exit') && msg.session_id) {
            const session = this.operatorSessions.get(msg.session_id);
            if (session && session.ws.readyState === 1) {
              session.ws.send(JSON.stringify(msg));
            }
          }
        } catch (err) {
          console.error(`[WS] Invalid message from agent ${agentId}:`, err.message);
        }
      });

      ws.on('close', () => {
        console.log(`[WS] Agent disconnected: ${agentId}`);
        if (this.clients.get(agentId) === ws) {
          this.clients.delete(agentId);
          this.broadcastAgentStatus(agentId, false);
          this.broadcastEvent('agent_ws', { agentId, online: false });
        }
      });

      ws.on('error', (err) => {
        console.error(`[WS] Error for agent ${agentId}:`, err.message);
        if (this.clients.get(agentId) === ws) {
          this.clients.delete(agentId);
          this.broadcastAgentStatus(agentId, false);
          this.broadcastEvent('agent_ws', { agentId, online: false });
        }
      });

      ws.send(JSON.stringify({ type: 'ping', timestamp: Date.now() }));
    });

    this.operatorWss.on('connection', (ws, request) => {
      const query = url.parse(request.url, true).query;
      const token = query.token;
      const agentId = query.agentId || null;

      if (!token) {
        ws.close(1008, 'Token required');
        return;
      }

      try {
        verifyJwtToken(token);
      } catch {
        ws.close(1008, 'Invalid token');
        return;
      }

      const sessionId = crypto.randomUUID();
      this.operatorSessions.set(sessionId, { ws, agentId });
      if (agentId) {
        console.log(`[WS] Operator PTY session ${sessionId.slice(0, 8)} attached to ${agentId.slice(0, 8)}`);
        ws.send(JSON.stringify({
          type: 'status',
          session_id: sessionId,
          agentOnline: this.isOnline(agentId),
        }));
      }

      ws.on('message', (raw) => {
        if (!agentId) return;
        try {
          const msg = JSON.parse(raw.toString());
          if (!['pty_start', 'pty_input', 'pty_resize', 'pty_close'].includes(msg.type)) {
            return;
          }
          const agentWs = this.clients.get(agentId);
          if (!agentWs || agentWs.readyState !== 1) {
            ws.send(JSON.stringify({ type: 'pty_error', error: 'Agent WebSocket is offline' }));
            return;
          }
          agentWs.send(JSON.stringify({ ...msg, session_id: sessionId }));
        } catch (err) {
          console.error('[WS] Operator message error:', err.message);
        }
      });

      ws.on('close', () => {
        this.operatorSessions.delete(sessionId);
        if (agentId) {
          const agentWs = this.clients.get(agentId);
          if (agentWs && agentWs.readyState === 1) {
            agentWs.send(JSON.stringify({ type: 'pty_close', session_id: sessionId }));
          }
        }
      });

      ws.on('error', () => {
        this.operatorSessions.delete(sessionId);
      });
    });
  }

  broadcastAgentStatus(agentId, agentOnline) {
    const payload = JSON.stringify({ type: 'status', agentOnline });
    for (const session of this.operatorSessions.values()) {
      if (session.agentId === agentId && session.ws.readyState === 1) {
        session.ws.send(payload);
      }
    }
  }

  broadcastEvent(event, data = {}) {
    const payload = JSON.stringify({ type: 'event', event, data, timestamp: Date.now() });
    for (const session of this.operatorSessions.values()) {
      if (session.ws.readyState === 1) {
        session.ws.send(payload);
      }
    }
  }

  sendTask(agentId, task) {
    const ws = this.clients.get(agentId);
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify({ type: 'task', payload: task }));
      return true;
    }
    return false;
  }

  disconnectAgent(agentId) {
    const ws = this.clients.get(agentId);
    if (ws) {
      try {
        if (ws.readyState === 1) {
          ws.send(JSON.stringify({ type: 'terminate' }));
        }
        ws.close(1000, 'Agent terminated');
      } catch {
        // ignore close error
      }
      this.clients.delete(agentId);
      this.broadcastAgentStatus(agentId, false);
      this.broadcastEvent('agent_ws', { agentId, online: false });
    }
  }

  isOnline(agentId) {
    const ws = this.clients.get(agentId);
    return !!(ws && ws.readyState === 1);
  }
}

module.exports = new WebSocketManager();
