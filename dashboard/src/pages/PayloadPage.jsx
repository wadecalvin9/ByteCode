import React, { useState, useEffect } from 'react';
import { payloadsApi, API_BASE, triggerBlobDownload } from '../utils/api';
import {
  Download,
  Cpu,
  Loader2,
  CheckCircle,
  AlertCircle,
  Globe,
  Terminal as TerminalIcon,
  Shield,
  Clock,
  Key,
  Wifi,
  ChevronDown,
  ChevronUp,
  Activity,
  User,
  Plus,
  X,
} from 'lucide-react';

const S = {
  page: { flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', minHeight: 0, background: 'var(--color-background)' },
  split: { flex: 1, display: 'flex', overflow: 'hidden', minHeight: 0 },
  left: { width: 340, flexShrink: 0, borderRight: '1px solid var(--color-border)', background: 'var(--color-surface)', overflowY: 'auto', display: 'flex', flexDirection: 'column' },
  section: { padding: '12px 14px', borderBottom: '1px solid var(--color-border-muted)', display: 'flex', flexDirection: 'column', gap: 10 },
  sectionTitle: { fontSize: 10, fontWeight: 600, color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' },
  label: { display: 'block', fontSize: 10.5, fontWeight: 500, color: 'var(--color-text-muted)', marginBottom: 4 },
  right: { flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', minHeight: 0, background: 'var(--color-background)' },
};

const PayloadPage = () => {
  const [serverUrls, setServerUrls] = useState(() => {
    const host = window.location.hostname;
    const protocol = window.location.protocol;
    const port = window.location.port && window.location.port !== '5173' ? window.location.port : '47101';
    return [`${protocol}//${host}:${port}`];
  });
  const [platform, setPlatform] = useState('windows');
  const [interval, setIntervalVal] = useState(10);
  const [jitter, setJitter] = useState(15);
  const [showGui, setShowGui] = useState(false);
  const [psk, setPsk] = useState('bytecode-c2-project-secret-key!!');
  const [discoveryUrl, setDiscoveryUrl] = useState('');
  const [workHoursEnabled, setWorkHoursEnabled] = useState(false);
  const [workStart, setWorkStart] = useState(9);
  const [workEnd, setWorkEnd] = useState(17);
  const [isGenerating, setIsGenerating] = useState(false);
  const [compilationLog, setCompilationLog] = useState([]);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [agentName, setAgentName] = useState('svchost');
  const [serverPskFp, setServerPskFp] = useState(null);
  const [pskMismatch, setPskMismatch] = useState(false);

  useEffect(() => {
    payloadsApi.config().then((cfg) => setServerPskFp(cfg.pskFingerprint)).catch(() => {});
  }, []);

  useEffect(() => {
    if (!serverPskFp || !window.crypto?.subtle) {
      setPskMismatch(false);
      return;
    }
    let active = true;
    const data = new TextEncoder().encode(psk);
    window.crypto.subtle.digest('SHA-256', data).then((buf) => {
      if (!active) return;
      const hex = Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 12);
      setPskMismatch(hex !== serverPskFp);
    }).catch(() => {});
    return () => { active = false; };
  }, [psk, serverPskFp]);

  const startLogSimulation = () => {
    const logs = [
      '[*] Initializing Go compilation environment...',
      '[*] Preparing ByteCode agent source...',
      '[*] Injecting C2 configuration into internal/config/config.go...',
      `[*] C2_POOL = ${serverUrls.join(',')}`,
      `[*] BEACON_INTERVAL = ${interval}s (jitter ${jitter}%)`,
      `[*] AGENT_IDENTITY = ${agentName}`,
      workHoursEnabled ? `[*] Work Hours = ${workStart}:00 - ${workEnd}:00` : '[*] Work Hours = 24/7',
      `[*] Target: GOOS=${platform} GOARCH=amd64`,
      `[*] Output: ${agentName}${platform === 'windows' ? '.exe' : ''}`,
    ];

    setCompilationLog([]);
    logs.forEach((log, i) => {
      setTimeout(() => {
        setCompilationLog((prev) => [...prev, log]);
      }, i * 300);
    });
  };

  const handleGenerate = async (e) => {
    e.preventDefault();
    setIsGenerating(true);
    setError(null);
    setResult(null);
    startLogSimulation();

    try {
      const data = await payloadsApi.generate({
        serverUrls: serverUrls.join(','),
        platform,
        showGui,
        interval,
        jitter,
        psk,
        discoveryUrl,
        agentName,
        workHours: {
          enabled: workHoursEnabled,
          start: workStart,
          end: workEnd,
        },
      });
      setCompilationLog((prev) => [...prev, `[+] Build succeeded: ${data.filename}`]);
      setResult(data);
    } catch (err) {
      setCompilationLog((prev) => [...prev, `[!] Build failed: ${err.message}`]);
      setError(err.message);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleDownload = async () => {
    if (!result) return;
    try {
      const baseUrl = API_BASE.endsWith('/api') ? API_BASE.slice(0, -4) : '';
      const token = localStorage.getItem('bytecode_token');
      const res = await fetch(`${baseUrl}${result.downloadUrl}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error('Failed to download payload');
      const blob = await res.blob();
      triggerBlobDownload(blob, result.filename || 'agent.exe');
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div style={S.page}>
      <div className="topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1 }}>
          <Cpu size={14} style={{ color: 'var(--color-primary)' }} />
          <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--color-text-header)' }}>Payload Builder</span>
        </div>
        {result && (
          <button type="button" onClick={handleDownload} className="btn btn-primary" style={{ padding: '4px 10px', fontSize: 11 }}>
            <Download size={12} /> Download {result.filename}
          </button>
        )}
      </div>

      <div style={S.split}>
        {/* Left Config Form */}
        <form onSubmit={handleGenerate} style={S.left}>
          <div style={S.section}>
            <div style={S.sectionTitle}>Target Platform</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              {['windows', 'linux'].map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPlatform(p)}
                  className={platform === p ? 'btn btn-primary' : 'btn btn-secondary'}
                  style={{ fontSize: 11, textTransform: 'uppercase' }}
                >
                  {p} x64
                </button>
              ))}
            </div>

            <div>
              <label style={S.label}>Binary Name</label>
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                <User size={12} style={{ position: 'absolute', left: 9, color: 'var(--color-text-dim)' }} />
                <input
                  type="text"
                  value={agentName}
                  onChange={(e) => setAgentName(e.target.value)}
                  className="input"
                  style={{ paddingLeft: 28, fontFamily: 'var(--font-mono)' }}
                  placeholder="svchost"
                />
              </div>
            </div>
          </div>

          <div style={S.section}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={S.sectionTitle}>C2 Endpoints</span>
              <button
                type="button"
                onClick={() => setServerUrls([...serverUrls, ''])}
                style={{ background: 'none', border: 'none', color: 'var(--color-primary)', fontSize: 10.5, fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 3 }}
              >
                <Plus size={11} /> Add
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {serverUrls.map((url, idx) => (
                <div key={idx} style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 4 }}>
                  <Globe size={12} style={{ position: 'absolute', left: 9, color: 'var(--color-text-dim)' }} />
                  <input
                    type="text"
                    value={url}
                    onChange={(e) => {
                      const next = [...serverUrls];
                      next[idx] = e.target.value;
                      setServerUrls(next);
                    }}
                    className="input"
                    style={{ paddingLeft: 28, fontFamily: 'var(--font-mono)', fontSize: 11.5 }}
                    placeholder="https://c2-node.com"
                  />
                  {serverUrls.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setServerUrls(serverUrls.filter((_, i) => i !== idx))}
                      className="btn btn-secondary"
                      style={{ padding: '5px 6px' }}
                      title="Remove"
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div>
                <label style={S.label}>Beacon (s)</label>
                <input
                  type="number"
                  value={interval}
                  onChange={(e) => setIntervalVal(e.target.value)}
                  className="input"
                  style={{ fontFamily: 'var(--font-mono)' }}
                />
              </div>
              <div>
                <label style={S.label}>Jitter (%)</label>
                <input
                  type="number"
                  value={jitter}
                  onChange={(e) => setJitter(e.target.value)}
                  className="input"
                  style={{ fontFamily: 'var(--font-mono)' }}
                />
              </div>
            </div>
          </div>

          <div style={S.section}>
            <button
              type="button"
              onClick={() => setShowAdvanced(!showAdvanced)}
              style={{ background: 'none', border: 'none', color: 'var(--color-text-muted)', fontSize: 10.5, fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: 0 }}
            >
              <span>ADVANCED OPTIONS</span>
              {showAdvanced ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>

            {showAdvanced && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 4 }}>
                <div>
                  <label style={S.label}>Encryption PSK</label>
                  <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                    <Key size={12} style={{ position: 'absolute', left: 9, color: 'var(--color-text-dim)' }} />
                    <input
                      type="text"
                      value={psk}
                      onChange={(e) => setPsk(e.target.value)}
                      className="input"
                      style={{ paddingLeft: 28, fontFamily: 'var(--font-mono)', fontSize: 11 }}
                    />
                  </div>
                </div>

                <div>
                  <label style={S.label}>Discovery URL</label>
                  <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                    <Wifi size={12} style={{ position: 'absolute', left: 9, color: 'var(--color-text-dim)' }} />
                    <input
                      type="text"
                      value={discoveryUrl}
                      onChange={(e) => setDiscoveryUrl(e.target.value)}
                      className="input"
                      style={{ paddingLeft: 28, fontFamily: 'var(--font-mono)', fontSize: 11 }}
                      placeholder="https://gist.github.com/..."
                    />
                  </div>
                </div>

                <div style={{ padding: '8px 10px', borderRadius: 4, background: 'var(--color-surface-raised)', border: '1px solid var(--color-border-muted)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 600, color: 'var(--color-text)' }}>
                      <Clock size={12} style={{ color: 'var(--color-warning)' }} /> Work Hours
                    </span>
                    <input
                      type="checkbox"
                      checked={workHoursEnabled}
                      onChange={(e) => setWorkHoursEnabled(e.target.checked)}
                    />
                  </div>
                  {workHoursEnabled && (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                      <div>
                        <label style={S.label}>Start (0-23)</label>
                        <input type="number" value={workStart} onChange={(e) => setWorkStart(e.target.value)} className="input" />
                      </div>
                      <div>
                        <label style={S.label}>End (0-23)</label>
                        <input type="number" value={workEnd} onChange={(e) => setWorkEnd(e.target.value)} className="input" />
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '7px 10px', borderRadius: 4, background: 'var(--color-surface-raised)', border: '1px solid var(--color-border-muted)', cursor: 'pointer' }}>
              <span style={{ fontSize: 11, fontWeight: 500, color: 'var(--color-text)' }}>Debug Console Window</span>
              <input type="checkbox" checked={showGui} onChange={(e) => setShowGui(e.target.checked)} />
            </label>
          </div>

          <div style={{ padding: '12px 14px' }}>
            <button type="submit" disabled={isGenerating} className="btn btn-primary" style={{ width: '100%', padding: '7px 12px', opacity: isGenerating ? 0.6 : 1 }}>
              {isGenerating ? <Loader2 size={13} style={{ animation: 'spin 1s linear infinite' }} /> : <Shield size={13} />}
              {isGenerating ? 'Building Artifact...' : 'Build Payload'}
            </button>
          </div>
        </form>

        {/* Right Build Output & Manifest */}
        <div style={S.right}>
          <div style={{ height: 32, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 14px', borderBottom: '1px solid var(--color-border)', background: 'var(--color-surface)' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 600, color: 'var(--color-text-header)' }}>
              <Activity size={12} style={{ color: 'var(--color-primary)' }} /> Build Output
            </span>
            <span style={{ fontSize: 10.5, fontFamily: 'var(--font-mono)', color: 'var(--color-text-dim)' }}>GOOS={platform} GOARCH=amd64</span>
          </div>

          <div className="scroll-area" style={{ flex: 1, padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 4, padding: 12, minHeight: 180, fontFamily: 'var(--font-mono)', fontSize: 11.5, lineHeight: 1.55 }}>
              {compilationLog.length === 0 ? (
                <div style={{ color: 'var(--color-text-dim)', display: 'flex', alignItems: 'center', gap: 8 }}>
                  <TerminalIcon size={13} />
                  <span>Configure target options and click &quot;Build Payload&quot; to compile.</span>
                </div>
              ) : (
                compilationLog.map((line, i) => (
                  <div key={i} style={{ color: line.startsWith('[+]') ? 'var(--color-success)' : line.startsWith('[!]') ? 'var(--color-error)' : 'var(--color-text)' }}>
                    {line}
                  </div>
                ))
              )}
            </div>

            {pskMismatch && (
              <div style={{ padding: '8px 10px', borderRadius: 4, border: '1px solid rgba(245,158,11,0.35)', background: 'rgba(245,158,11,0.08)', display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, color: 'var(--color-warning)' }}>
                <AlertCircle size={14} style={{ flexShrink: 0 }} />
                <span>Encryption PSK does not match the active server PSK (fingerprint <code style={{ fontFamily: 'var(--font-mono)' }}>{serverPskFp}</code>). The built agent will fail decryption unless the server PSK matches.</span>
              </div>
            )}

            {result && (
              <div style={{ padding: '10px 12px', borderRadius: 4, border: '1px solid rgba(16,185,129,0.3)', background: 'rgba(16,185,129,0.06)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <CheckCircle size={16} style={{ color: 'var(--color-success)' }} />
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--color-text-header)' }}>Artifact Ready</div>
                    <div style={{ fontSize: 11, fontFamily: 'var(--font-mono)', color: 'var(--color-success)' }}>{result.filename}</div>
                  </div>
                </div>
                <button type="button" onClick={handleDownload} className="btn btn-primary">
                  <Download size={12} /> Download
                </button>
              </div>
            )}

            {error && (
              <div style={{ padding: '10px 12px', borderRadius: 4, border: '1px solid rgba(239,68,68,0.3)', background: 'rgba(239,68,68,0.06)', display: 'flex', alignItems: 'center', gap: 10 }}>
                <AlertCircle size={16} style={{ color: 'var(--color-error)' }} />
                <div>
                  <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--color-error)' }}>Build Failed</div>
                  <div style={{ fontSize: 11, color: 'var(--color-text-muted)' }}>{error}</div>
                </div>
              </div>
            )}

            <div style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 4, overflow: 'hidden' }}>
              <div style={{ padding: '6px 10px', borderBottom: '1px solid var(--color-border-muted)', fontSize: 10, fontWeight: 600, color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                Artifact Manifest
              </div>
              <pre style={{ margin: 0, padding: 10, fontSize: 11, fontFamily: 'var(--font-mono)', color: 'var(--color-text)', overflowX: 'auto' }}>
                {JSON.stringify({
                  identity: agentName,
                  architecture: `${platform}/amd64`,
                  c2_pool: serverUrls,
                  beacon: `${interval}s (${jitter}% jitter)`,
                  encryption: 'AES-256-GCM',
                  mode: showGui ? 'DEBUG' : 'STEALTH',
                  work_hours: workHoursEnabled ? `${workStart}:00-${workEnd}:00` : '24/7',
                  discovery: discoveryUrl || 'STATIC',
                }, null, 2)}
              </pre>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default PayloadPage;
