const { WebSocketServer } = require('ws');
const url = require('url');
const crypto = require('crypto');
const { verifyJwtToken } = require('../middleware/auth');
const { db } = require('../config/db');
const { encrypt, decrypt } = require('./crypto');
const socksManager = require('./socksManager');

class WebSocketManager {
  constructor() {
    this.agentWss = null;
    this.operatorWss = null;
    this.clients = new Map();          // AgentID -> { ws, encrypted }
    this.operatorSessions = new Map(); // SessionID -> { ws, agentId }
    this.heartbeatInterval = null;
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

    // Periodic ping/pong heartbeat to detect dead NAT/tunnel connections
    this.heartbeatInterval = setInterval(() => {
      for (const [agentId, entry] of this.clients.entries()) {
        if (!entry.ws.isAlive) {
          console.log(`[WS] Terminating unresponsive agent socket: ${agentId}`);
          entry.ws.terminate();
          this.clients.delete(agentId);
          this.broadcastAgentStatus(agentId, false);
          this.broadcastEvent('agent_ws', { agentId, online: false });
          continue;
        }
        entry.ws.isAlive = false;
        entry.ws.ping();
      }
      for (const [sessionId, session] of this.operatorSessions.entries()) {
        if (!session.ws.isAlive) {
          session.ws.terminate();
          this.operatorSessions.delete(sessionId);
          continue;
        }
        session.ws.isAlive = false;
        session.ws.ping();
      }
    }, 25000);
    if (this.heartbeatInterval.unref) {
      this.heartbeatInterval.unref();
    }

    this.agentWss.on('connection', (ws, request) => {
      const query = url.parse(request.url, true).query;
      const agentId = query.id;
      const apiKey = query.key;
      const encrypted = query.enc === '1';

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

      ws.isAlive = true;
      ws.on('pong', () => { ws.isAlive = true; });

      console.log(`[WS] Agent connected: ${agentId} (enc=${encrypted})`);
      this.clients.set(agentId, { ws, encrypted });
      this.broadcastAgentStatus(agentId, true);
      this.broadcastEvent('agent_ws', { agentId, online: true });

      ws.on('message', (raw, isBinary) => {
        ws.isAlive = true;
        try {
          const text = isBinary ? decrypt(Buffer.from(raw)) : raw.toString();
          const msg = JSON.parse(text);
          if ((msg.type === 'pty_output' || msg.type === 'pty_exit') && msg.session_id) {
            const session = this.operatorSessions.get(msg.session_id);
            if (session && session.ws.readyState === 1) {
              session.ws.send(JSON.stringify(msg));
            }
          } else if (['socks_opened', 'socks_data', 'socks_close'].includes(msg.type) && msg.stream_id) {
            socksManager.handleAgentMessage(msg);
          }
        } catch (err) {
          console.error(`[WS] Invalid message from agent ${agentId}:`, err.message);
        }
      });

      ws.on('close', () => {
        console.log(`[WS] Agent disconnected: ${agentId}`);
        const current = this.clients.get(agentId);
        if (current && current.ws === ws) {
          this.clients.delete(agentId);
          this.broadcastAgentStatus(agentId, false);
          this.broadcastEvent('agent_ws', { agentId, online: false });
        }
      });

      ws.on('error', (err) => {
        console.error(`[WS] Error for agent ${agentId}:`, err.message);
        const current = this.clients.get(agentId);
        if (current && current.ws === ws) {
          this.clients.delete(agentId);
          this.broadcastAgentStatus(agentId, false);
          this.broadcastEvent('agent_ws', { agentId, online: false });
        }
      });

      this.sendToAgent(agentId, { type: 'ping', timestamp: Date.now() });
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

      ws.isAlive = true;
      ws.on('pong', () => { ws.isAlive = true; });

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
        ws.isAlive = true;
        if (!agentId) return;
        try {
          const msg = JSON.parse(raw.toString());
          if (!['pty_start', 'pty_input', 'pty_resize', 'pty_close'].includes(msg.type)) {
            return;
          }
          if (!this.sendToAgent(agentId, { ...msg, session_id: sessionId })) {
            ws.send(JSON.stringify({ type: 'pty_error', error: 'Agent WebSocket is offline' }));
          }
        } catch (err) {
          console.error('[WS] Operator message error:', err.message);
        }
      });

      ws.on('close', () => {
        this.operatorSessions.delete(sessionId);
        if (agentId) {
          this.sendToAgent(agentId, { type: 'pty_close', session_id: sessionId });
        }
      });

      ws.on('error', () => {
        this.operatorSessions.delete(sessionId);
      });
    });
  }

  sendToAgent(agentId, obj) {
    const entry = this.clients.get(agentId);
    if (!entry || entry.ws.readyState !== 1) return false;
    const json = JSON.stringify(obj);
    if (entry.encrypted) {
      entry.ws.send(encrypt(json), { binary: true });
    } else {
      entry.ws.send(json);
    }
    return true;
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
    return this.sendToAgent(agentId, { type: 'task', payload: task });
  }

  disconnectAgent(agentId) {
    const entry = this.clients.get(agentId);
    if (entry) {
      try {
        if (entry.ws.readyState === 1) {
          this.sendToAgent(agentId, { type: 'terminate' });
        }
        entry.ws.close(1000, 'Agent terminated');
      } catch {
        // ignore close error
      }
      this.clients.delete(agentId);
      this.broadcastAgentStatus(agentId, false);
      this.broadcastEvent('agent_ws', { agentId, online: false });
    }
  }

  isOnline(agentId) {
    const entry = this.clients.get(agentId);
    return !!(entry && entry.ws.readyState === 1);
  }
}

module.exports = new WebSocketManager();
