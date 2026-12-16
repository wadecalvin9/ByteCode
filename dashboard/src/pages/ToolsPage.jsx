import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  Wrench,
  Search,
  Download,
  Play,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Terminal,
  FolderCog,
  Save,
} from 'lucide-react';
import { toolsApi } from '../utils/api';

const ToolsPage = () => {
  const [tools, setTools] = useState([]);
  const [socks, setSocks] = useState({ listening: false, port: 1080, activeAgentId: null, agentOnline: false });
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [category, setCategory] = useState('All');
  const [selectedId, setSelectedId] = useState('nmap');

  const [argsInput, setArgsInput] = useState('');
  const [useSocks, setUseSocks] = useState(false);
  const [running, setRunning] = useState(false);
  const [installingId, setInstallingId] = useState(null);
  const [outputLog, setOutputLog] = useState('');
  const [editingPath, setEditingPath] = useState(false);
  const [customPathInput, setCustomPathInput] = useState('');

  const fetchTools = useCallback(async () => {
    try {
      const data = await toolsApi.list();
      setTools(data.tools || []);
      if (data.socks) setSocks(data.socks);
    } catch (err) {
      setOutputLog(`[error] Failed to load tools: ${err.message}`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(fetchTools, 0);
    return () => clearTimeout(timer);
  }, [fetchTools]);

  const selectedTool = useMemo(
    () => tools.find((t) => t.id === selectedId) || tools[0] || null,
    [tools, selectedId]
  );

  const selectTool = (tool) => {
    setSelectedId(tool.id);
    setArgsInput(tool.defaultArgs || '');
    setUseSocks(false);
    setEditingPath(false);
    setCustomPathInput(tool.customPath || tool.resolvedPath || '');
  };

  const categories = useMemo(
    () => ['All', ...Array.from(new Set(tools.map((t) => t.category)))],
    [tools]
  );

  const filteredTools = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tools.filter((t) => {
      const matchCat = category === 'All' || t.category === category;
      const matchQ = !q || t.name.toLowerCase().includes(q) || t.description.toLowerCase().includes(q) || t.category.toLowerCase().includes(q);
      return matchCat && matchQ;
    });
  }, [tools, category, searchQuery]);

  const handleInstall = async (tool) => {
    setInstallingId(tool.id);
    setOutputLog(`[*] Installing ${tool.name}...\n`);
    try {
      const res = await toolsApi.install(tool.id);
      setOutputLog((prev) => `${prev}${res.output || ''}\n[+] ${tool.name} installed successfully.`);
      await fetchTools();
    } catch (err) {
      setOutputLog((prev) => `${prev}[!] Install failed: ${err.message}`);
    } finally {
      setInstallingId(null);
    }
  };

  const handleSavePath = async () => {
    if (!selectedTool) return;
    try {
      await toolsApi.setConfig(selectedTool.id, customPathInput);
      setEditingPath(false);
      await fetchTools();
    } catch (err) {
      setOutputLog(`[!] Failed to save path: ${err.message}`);
    }
  };

  const handleRun = async (e) => {
    e.preventDefault();
    if (!selectedTool || running) return;
    setRunning(true);
    const runArgs = argsInput || selectedTool.defaultArgs || '';
    setOutputLog(`$ ${selectedTool.binary} ${runArgs}\n`);
    try {
      const res = await toolsApi.run(selectedTool.id, runArgs, useSocks);
      setOutputLog(`$ ${res.command || selectedTool.binary}\n\n${res.output}`);
    } catch (err) {
      setOutputLog(`[!] Execution error: ${err.message}`);
    } finally {
      setRunning(false);
    }
  };

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', minHeight: 0, background: 'var(--color-background)' }}>
      {/* Topbar */}
      <div className="topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1 }}>
          <Wrench size={14} style={{ color: 'var(--color-primary)' }} />
          <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--color-text-header)' }}>Tool Marketplace &amp; Runner</span>
          <span style={{ fontSize: 11, fontFamily: 'var(--font-mono)', color: 'var(--color-text-muted)' }}>
            ({tools.filter((t) => t.installed).length}/{tools.length} ready)
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <Search size={12} style={{ position: 'absolute', left: 8, color: 'var(--color-text-dim)' }} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search tools..."
              className="input"
              style={{ width: 190, paddingLeft: 26, fontSize: 11.5 }}
            />
          </div>
          <button type="button" onClick={fetchTools} className="btn btn-secondary" title="Re-scan installed tools">
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} /> Scan
          </button>
        </div>
      </div>

      {/* Category Filter Bar */}
      <div style={{ height: 32, flexShrink: 0, display: 'flex', alignItems: 'center', gap: 4, padding: '0 14px', borderBottom: '1px solid var(--color-border-muted)', background: 'var(--color-surface)' }}>
        {categories.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategory(cat)}
            style={{
              padding: '3px 9px',
              borderRadius: 3,
              border: '1px solid',
              borderColor: category === cat ? 'rgba(59,130,246,0.35)' : 'transparent',
              background: category === cat ? 'rgba(59,130,246,0.12)' : 'transparent',
              color: category === cat ? 'var(--color-primary)' : 'var(--color-text-muted)',
              fontSize: 11,
              fontWeight: category === cat ? 600 : 500,
              cursor: 'pointer',
            }}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Split Pane */}
      <div style={{ flex: 1, display: 'flex', overflow: 'hidden', minHeight: 0 }}>
        {/* Left Catalog */}
        <div className="scroll-area" style={{ width: 380, flexShrink: 0, borderRight: '1px solid var(--color-border)', background: 'var(--color-surface)' }}>
          {filteredTools.map((tool) => {
            const isSelected = selectedTool?.id === tool.id;
            return (
              <div
                key={tool.id}
                onClick={() => selectTool(tool)}
                style={{
                  padding: '10px 14px',
                  borderBottom: '1px solid var(--color-border-muted)',
                  background: isSelected ? 'rgba(59,130,246,0.08)' : 'transparent',
                  borderLeft: isSelected ? '2px solid var(--color-primary)' : '2px solid transparent',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--color-text-header)' }}>{tool.name}</span>
                    <span className="type-badge" style={{ fontSize: 9.5 }}>{tool.category}</span>
                    {tool.socksSupported && (
                      <span style={{ fontSize: 9.5, fontFamily: 'var(--font-mono)', color: 'var(--color-primary)', padding: '1px 4px', borderRadius: 3, background: 'rgba(59,130,246,0.1)' }}>
                        SOCKS5
                      </span>
                    )}
                  </div>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 10.5, fontWeight: 600, color: tool.installed ? 'var(--color-success)' : 'var(--color-text-dim)' }}>
                    {tool.installed ? <CheckCircle2 size={11} /> : <AlertCircle size={11} />}
                    {tool.installed ? 'Installed' : 'Missing'}
                  </span>
                </div>

                <p style={{ fontSize: 11, color: 'var(--color-text-muted)', lineHeight: 1.45, margin: 0 }}>
                  {tool.description}
                </p>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 2 }}>
                  <span style={{ fontSize: 10.5, fontFamily: 'var(--font-mono)', color: 'var(--color-text-dim)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 230 }}>
                    {tool.resolvedPath || tool.installHint}
                  </span>
                  {!tool.installed && tool.canInstall && (
                    <button
                      type="button"
                      disabled={installingId === tool.id}
                      onClick={(e) => { e.stopPropagation(); handleInstall(tool); }}
                      className="btn btn-primary"
                      style={{ padding: '2px 8px', fontSize: 10.5 }}
                    >
                      {installingId === tool.id ? <Loader2 size={11} style={{ animation: 'spin 1s linear infinite' }} /> : <Download size={11} />}
                      Install
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Right Runner & Output */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', minHeight: 0, background: 'var(--color-background)' }}>
          {selectedTool ? (
            <>
              <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--color-border)', background: 'var(--color-surface)', display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--color-text-header)' }}>{selectedTool.name}</div>
                    <div style={{ fontSize: 11, fontFamily: 'var(--font-mono)', color: 'var(--color-text-muted)' }}>
                      {selectedTool.resolvedPath || `Not detected — ${selectedTool.installHint}`}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <button
                      type="button"
                      onClick={() => {
                        setCustomPathInput(selectedTool.customPath || selectedTool.resolvedPath || '');
                        setEditingPath((v) => !v);
                      }}
                      className="btn btn-secondary"
                      style={{ fontSize: 11 }}
                    >
                      <FolderCog size={12} /> Set Path
                    </button>
                    {!selectedTool.installed && selectedTool.canInstall && (
                      <button
                        type="button"
                        disabled={installingId === selectedTool.id}
                        onClick={() => handleInstall(selectedTool)}
                        className="btn btn-primary"
                        style={{ fontSize: 11 }}
                      >
                        {installingId === selectedTool.id ? <Loader2 size={12} style={{ animation: 'spin 1s linear infinite' }} /> : <Download size={12} />}
                        Install
                      </button>
                    )}
                  </div>
                </div>

                {editingPath && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <input
                      type="text"
                      value={customPathInput}
                      onChange={(e) => setCustomPathInput(e.target.value)}
                      placeholder="Full path to executable (leave blank to clear)..."
                      className="input"
                      style={{ flex: 1, fontFamily: 'var(--font-mono)', fontSize: 11.5 }}
                    />
                    <button type="button" onClick={handleSavePath} className="btn btn-primary">
                      <Save size={12} /> Save
                    </button>
                  </div>
                )}

                <form onSubmit={handleRun} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <div style={{ flex: 1, position: 'relative', display: 'flex', alignItems: 'center' }}>
                    <Terminal size={12} style={{ position: 'absolute', left: 9, color: 'var(--color-primary)' }} />
                    <input
                      type="text"
                      value={argsInput}
                      onChange={(e) => setArgsInput(e.target.value)}
                      placeholder={selectedTool.guiOnly ? 'Optional arguments (e.g. path to .pcap)...' : `Arguments (e.g. ${selectedTool.defaultArgs || '-h'})`}
                      className="input"
                      style={{ paddingLeft: 28, fontFamily: 'var(--font-mono)' }}
                    />
                  </div>

                  {selectedTool.socksSupported && (
                    <label
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11, color: useSocks ? 'var(--color-primary)' : 'var(--color-text-muted)', cursor: 'pointer', whiteSpace: 'nowrap', padding: '4px 8px', borderRadius: 4, border: '1px solid var(--color-border)', background: 'var(--color-surface-raised)' }}
                      title={`Route through SOCKS5 127.0.0.1:${socks.port}`}
                    >
                      <input type="checkbox" checked={useSocks} onChange={(e) => setUseSocks(e.target.checked)} />
                      <span>Via SOCKS5</span>
                    </label>
                  )}

                  <button
                    type="submit"
                    disabled={running || !selectedTool.installed}
                    className="btn btn-primary"
                    style={{ opacity: !selectedTool.installed ? 0.5 : 1 }}
                  >
                    {running ? <Loader2 size={12} style={{ animation: 'spin 1s linear infinite' }} /> : <Play size={12} />}
                    {selectedTool.guiOnly ? 'Launch' : 'Run'}
                  </button>
                </form>

                {useSocks && !socks.agentOnline && (
                  <div style={{ fontSize: 11, color: 'var(--color-warning)' }}>
                    Warning: No online SOCKS5 pivot target selected. Choose an endpoint in Network Map first.
                  </div>
                )}
              </div>

              <div className="scroll-area" style={{ flex: 1, padding: 14 }}>
                <pre style={{ margin: 0, fontFamily: 'var(--font-mono)', fontSize: 11.5, lineHeight: 1.5, color: 'var(--color-text)', whiteSpace: 'pre-wrap' }}>
                  {outputLog || `Select an installed tool and click "${selectedTool.guiOnly ? 'Launch' : 'Run'}" to execute it locally${selectedTool.socksSupported ? ' (optionally pivoted through SOCKS5)' : ''}.`}
                </pre>
              </div>
            </>
          ) : (
            <div className="dash-empty"><p>No tools found</p></div>
          )}
        </div>
      </div>
    </div>
  );
};

export default ToolsPage;
