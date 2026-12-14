import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { Play, Square, RotateCcw, Trash2 } from 'lucide-react';
import { API_BASE } from '../utils/api';

function encodeBase64Utf8(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function decodeBase64Bytes(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function getOperatorWsUrl(agentId) {
  const token = localStorage.getItem('bytecode_token') || '';
  if (API_BASE.startsWith('http')) {
    const base = API_BASE.replace(/^http/, 'ws').replace(/\/api$/, '');
    return `${base}/ws/operator?token=${encodeURIComponent(token)}&agentId=${encodeURIComponent(agentId)}`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws/operator?token=${encodeURIComponent(token)}&agentId=${encodeURIComponent(agentId)}`;
}

const LiveTerminal = ({ agentId, os }) => {
  const containerRef = useRef(null);
  const termRef = useRef(null);
  const fitRef = useRef(null);
  const wsRef = useRef(null);

  const defaultShell = (os || '').toLowerCase().includes('win') ? 'cmd' : 'sh';
  const [shell, setShell] = useState(defaultShell);
  const [wsState, setWsState] = useState('connecting'); // connecting | ready | offline | error
  const [shellRunning, setShellRunning] = useState(false);
  const shellRunningRef = useRef(false);

  const setRunning = useCallback((val) => {
    shellRunningRef.current = val;
    setShellRunning(val);
  }, []);

  const sendMsg = useCallback((msg) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg));
      return true;
    }
    return false;
  }, []);

  const startShell = useCallback((selectedShell) => {
    const cols = termRef.current?.cols || 100;
    const rows = termRef.current?.rows || 30;
    if (sendMsg({ type: 'pty_start', shell: selectedShell || shell, cols, rows })) {
      setRunning(true);
      setTimeout(() => termRef.current?.focus(), 20);
    }
  }, [sendMsg, shell, setRunning]);

  const stopShell = useCallback(() => {
    sendMsg({ type: 'pty_close' });
    setRunning(false);
  }, [sendMsg, setRunning]);

  useEffect(() => {
    const term = new Terminal({
      cursorBlink: true,
      fontFamily: '"Geist Mono", "Consolas", monospace',
      fontSize: 12,
      lineHeight: 1.35,
      theme: {
        background: '#080c10',
        foreground: '#cbd5e1',
        cursor: '#3b82f6',
        selectionBackground: 'rgba(59, 130, 246, 0.28)',
        black: '#0f172a',
        red: '#ef4444',
        green: '#10b981',
        yellow: '#f59e0b',
        blue: '#3b82f6',
        magenta: '#a855f7',
        cyan: '#06b6d4',
        white: '#f1f5f9',
      },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(containerRef.current);
    fit.fit();

    termRef.current = term;
    fitRef.current = fit;

    const ws = new WebSocket(getOperatorWsUrl(agentId));
    wsRef.current = ws;

    ws.onopen = () => {
      term.writeln('\x1b[90m[relay] Connected to ByteCode WebSocket hub.\x1b[0m');
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'status') {
          setWsState(msg.agentOnline ? 'ready' : 'offline');
          if (!msg.agentOnline) {
            setRunning(false);
            term.writeln('\x1b[33m[relay] Agent WebSocket is currently offline.\x1b[0m');
          } else if (msg.session_id) {
            term.writeln('\x1b[32m[relay] Agent WebSocket online. Click "Start Shell" to attach.\x1b[0m');
          }
        } else if (msg.type === 'pty_output' && msg.data) {
          term.write(decodeBase64Bytes(msg.data));
        } else if (msg.type === 'pty_exit') {
          setRunning(false);
          term.writeln(`\r\n\x1b[90m[shell exited with code ${msg.code ?? 0}${msg.error ? `: ${msg.error}` : ''}]\x1b[0m`);
        } else if (msg.type === 'pty_error') {
          term.writeln(`\r\n\x1b[31m[error] ${msg.error}\x1b[0m`);
          setRunning(false);
        }
      } catch {
        // ignore malformed frames
      }
    };

    ws.onclose = () => {
      setWsState('error');
      setRunning(false);
    };

    const dataDisp = term.onData((data) => {
      if (shellRunningRef.current && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({
          type: 'pty_input',
          data: encodeBase64Utf8(data),
        }));
      }
    });

    const ro = new ResizeObserver(() => {
      try {
        fit.fit();
        if (shellRunningRef.current && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'pty_resize', cols: term.cols, rows: term.rows }));
        }
      } catch {
        // ignore resize before layout
      }
    });
    if (containerRef.current) ro.observe(containerRef.current);

    return () => {
      ro.disconnect();
      dataDisp.dispose();
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'pty_close' }));
      }
      ws.close();
      term.dispose();
    };
  }, [agentId, setRunning]);

  const statusColor =
    wsState === 'ready' ? 'var(--color-success)' :
    wsState === 'offline' ? 'var(--color-warning)' :
    wsState === 'error' ? 'var(--color-error)' : 'var(--color-text-muted)';

  const statusText =
    wsState === 'ready' ? (shellRunning ? 'Live Duplex Session' : 'Agent WS Ready') :
    wsState === 'offline' ? 'Agent WS Offline' :
    wsState === 'error' ? 'Relay Disconnected' : 'Connecting...';

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', minHeight: 0, background: '#080c10' }}>
      {/* Control Toolbar */}
      <div style={{ height: 32, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 12px', background: 'var(--color-surface)', borderBottom: '1px solid var(--color-border-muted)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ width: 6, height: 6, borderRadius: '50%', background: statusColor }} />
          <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--color-text)' }}>{statusText}</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <select
            value={shell}
            onChange={(e) => setShell(e.target.value)}
            disabled={shellRunning}
            style={{
              background: 'var(--color-surface-raised)',
              border: '1px solid var(--color-border)',
              borderRadius: 3,
              color: 'var(--color-text)',
              fontSize: 11,
              padding: '2px 6px',
              outline: 'none',
            }}
          >
            {(os || '').toLowerCase().includes('win') ? (
              <>
                <option value="cmd">cmd.exe</option>
                <option value="powershell">powershell.exe</option>
              </>
            ) : (
              <>
                <option value="sh">/bin/sh</option>
                <option value="bash">/bin/bash</option>
              </>
            )}
          </select>

          {!shellRunning ? (
            <button
              type="button"
              onClick={() => startShell(shell)}
              disabled={wsState !== 'ready'}
              className="btn btn-primary"
              style={{ padding: '2px 8px', fontSize: 11, opacity: wsState !== 'ready' ? 0.5 : 1 }}
            >
              <Play size={11} /> Start Shell
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => startShell(shell)}
                className="btn btn-secondary"
                style={{ padding: '2px 8px', fontSize: 11 }}
                title="Restart shell"
              >
                <RotateCcw size={11} /> Restart
              </button>
              <button
                type="button"
                onClick={stopShell}
                className="btn btn-danger"
                style={{ padding: '2px 8px', fontSize: 11 }}
              >
                <Square size={11} /> Stop
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => termRef.current?.clear()}
            className="btn btn-secondary"
            style={{ padding: '2px 7px', fontSize: 11 }}
            title="Clear screen"
          >
            <Trash2 size={11} />
          </button>
        </div>
      </div>

      {/* xterm.js Canvas */}
      <div ref={containerRef} style={{ flex: 1, minHeight: 0, padding: '6px 8px', overflow: 'hidden' }} />
    </div>
  );
};

export default LiveTerminal;
