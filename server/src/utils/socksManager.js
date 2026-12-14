const net = require('net');
const crypto = require('crypto');

/**
 * SOCKS5 Manager multiplexes operator SOCKS5 connections over /ws/agent.
 * Operator tool (e.g. Proxychains / browser) -> 127.0.0.1:1080 -> WS -> Target Agent
 */
class SocksManager {
  constructor() {
    this.wsManager = null;
    this.operatorServer = null;
    this.activeAgentId = null;
    this.streams = new Map(); // streamId -> { socket, state, targetAgentId }
    this.port = Number(process.env.SOCKS_PORT || 1080);
    this.listening = false;
  }

  initialize(wsManager) {
    this.wsManager = wsManager;
    if (process.env.SOCKS_PORT === '0') {
      return;
    }

    this.operatorServer = net.createServer((socket) => {
      this.handleOperatorConnection(socket);
    });

    this.operatorServer.on('error', (err) => {
      this.listening = false;
      console.warn(`[SOCKS] Listener unavailable on 127.0.0.1:${this.port}: ${err.message}`);
    });

    this.operatorServer.listen(this.port, '127.0.0.1', () => {
      this.listening = true;
      console.log(`[SOCKS] Multiplexed SOCKS5 proxy listening on 127.0.0.1:${this.port}`);
    });
  }

  setTargetAgent(agentId) {
    this.activeAgentId = agentId || null;
    return this.getStatus();
  }

  getStatus() {
    return {
      listening: this.listening,
      port: this.port,
      activeAgentId: this.activeAgentId,
      activeStreams: this.streams.size,
      agentOnline: !!(this.activeAgentId && this.wsManager?.isOnline(this.activeAgentId)),
    };
  }

  handleOperatorConnection(socket) {
    let stage = 'greeting';
    let streamId = null;
    let buffer = Buffer.alloc(0);

    const cleanup = () => {
      if (streamId && this.streams.has(streamId)) {
        const entry = this.streams.get(streamId);
        this.streams.delete(streamId);
        if (entry?.targetAgentId && this.wsManager) {
          this.wsManager.sendToAgent(entry.targetAgentId, { type: 'socks_close', stream_id: streamId });
        }
      }
    };

    socket.on('close', cleanup);
    socket.on('error', cleanup);

    socket.on('data', (chunk) => {
      if (stage === 'streaming' && streamId) {
        const entry = this.streams.get(streamId);
        if (entry && this.wsManager) {
          this.wsManager.sendToAgent(entry.targetAgentId, {
            type: 'socks_data',
            stream_id: streamId,
            data: chunk.toString('base64'),
          });
        }
        return;
      }

      buffer = Buffer.concat([buffer, chunk]);

      if (stage === 'greeting') {
        if (buffer.length < 2) return;
        const ver = buffer[0];
        const nMethods = buffer[1];
        if (ver !== 0x05) {
          socket.destroy();
          return;
        }
        if (buffer.length < 2 + nMethods) return;
        buffer = buffer.slice(2 + nMethods);
        stage = 'request';
        socket.write(Buffer.from([0x05, 0x00])); // No auth
      }

      if (stage === 'request') {
        if (buffer.length < 4) return;
        const ver = buffer[0];
        const cmd = buffer[1];
        const atyp = buffer[3];
        if (ver !== 0x05 || cmd !== 0x01) {
          socket.end(Buffer.from([0x05, 0x07, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
          return;
        }

        let host = '';
        let portOffset = 0;

        if (atyp === 0x01) {
          if (buffer.length < 10) return;
          host = `${buffer[4]}.${buffer[5]}.${buffer[6]}.${buffer[7]}`;
          portOffset = 8;
        } else if (atyp === 0x03) {
          if (buffer.length < 5) return;
          const domainLen = buffer[4];
          if (buffer.length < 5 + domainLen + 2) return;
          host = buffer.slice(5, 5 + domainLen).toString('utf8');
          portOffset = 5 + domainLen;
        } else if (atyp === 0x04) {
          if (buffer.length < 22) return;
          const parts = [];
          for (let i = 0; i < 16; i += 2) {
            parts.push(buffer.readUInt16BE(4 + i).toString(16));
          }
          host = `[${parts.join(':')}]`;
          portOffset = 20;
        } else {
          socket.end(Buffer.from([0x05, 0x08, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
          return;
        }

        const port = buffer.readUInt16BE(portOffset);
        const addr = `${host}:${port}`;

        if (!this.activeAgentId || !this.wsManager?.isOnline(this.activeAgentId)) {
          socket.end(Buffer.from([0x05, 0x01, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
          return;
        }

        streamId = crypto.randomUUID();
        const targetAgentId = this.activeAgentId;
        this.streams.set(streamId, { socket, targetAgentId, stage: 'connecting' });
        stage = 'connecting';

        this.wsManager.sendToAgent(targetAgentId, {
          type: 'socks_open',
          stream_id: streamId,
          addr,
        });
      }
    });
  }

  handleAgentMessage(msg) {
    const entry = this.streams.get(msg.stream_id);
    if (!entry) return;

    if (msg.type === 'socks_opened') {
      if (msg.ok) {
        entry.stage = 'streaming';
        entry.socket.write(Buffer.from([0x05, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
      } else {
        entry.socket.end(Buffer.from([0x05, 0x05, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
        this.streams.delete(msg.stream_id);
      }
    } else if (msg.type === 'socks_data' && msg.data) {
      entry.socket.write(Buffer.from(msg.data, 'base64'));
    } else if (msg.type === 'socks_close') {
      this.streams.delete(msg.stream_id);
      entry.socket.end();
    }
  }
}

module.exports = new SocksManager();
