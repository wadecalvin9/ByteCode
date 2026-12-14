import React, { useEffect, useState } from 'react';
import { 
  Database, 
  Search, 
  Download, 
  ExternalLink, 
  RefreshCw, 
  Monitor,
  Terminal,
  ChevronDown,
  ChevronUp,
  FileText,
  AlertCircle
} from 'lucide-react';
import { tasksApi, triggerBlobDownload } from '../utils/api';
import { formatDistanceToNow } from 'date-fns';
import { Link } from 'react-router-dom';

const ResultRow = ({ result }) => {
  const [expanded, setExpanded] = useState(false);
  const [downloadError, setDownloadError] = useState(null);

  const handleHeaderDownload = async (e) => {
    e.stopPropagation();
    setDownloadError(null);
    const output = result.output || '';
    if (output.startsWith('FILE_EXFILTRATED:')) {
      const fullPath = output.replace('FILE_EXFILTRATED:', '');
      const fileBasename = fullPath.split(/[\\/]/).pop();
      const filename = fileBasename.split('_').slice(1).join('_') || fileBasename;
      try {
        const response = await tasksApi.download(result.agent_id, fileBasename);
        if (!response.ok) {
          const errorData = await response.json().catch(() => ({}));
          throw new Error(errorData.error || `Server returned ${response.status}`);
        }
        const blob = await response.blob();
        triggerBlobDownload(new Blob([blob], { type: 'application/octet-stream' }), filename);
      } catch (err) {
        console.error('Download error:', err);
        setDownloadError(err.message);
      }
      return;
    }
    const ext = result.task_type?.includes('json') ? 'json' : 'txt';
    triggerBlobDownload(new Blob([output], { type: 'text/plain;charset=utf-8' }), `${result.task_type || 'output'}_${result.id.slice(0, 8)}.${ext}`);
  };

  const renderContent = () => {
    const output = result.output;
    if (!output) return <div className="p-4 text-slate-500 italic text-xs">No output returned from agent</div>;

    if (output.startsWith('FILE_EXFILTRATED:')) {
      const fullPath = output.replace('FILE_EXFILTRATED:', '');
      const fileBasename = fullPath.split(/[\\/]/).pop();
      const filename = fileBasename.split('_').slice(1).join('_') || fileBasename;
      
      return (
        <div style={{ padding: '8px 10px', borderRadius: 4, background: 'var(--color-surface-raised)', border: '1px solid var(--color-border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <Download size={14} style={{ color: 'var(--color-primary)', flexShrink: 0 }} />
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--color-text-header)' }}>{filename}</div>
              <div style={{ fontSize: 10.5, fontFamily: 'var(--font-mono)', color: 'var(--color-text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{fullPath}</div>
            </div>
          </div>
          <button
            onClick={async () => {
              setDownloadError(null);
              try {
                const response = await tasksApi.download(result.agent_id, fileBasename);
                if (!response.ok) {
                  const errorData = await response.json().catch(() => ({}));
                  throw new Error(errorData.error || `Server returned ${response.status}`);
                }
                const blob = await response.blob();
                triggerBlobDownload(new Blob([blob], { type: 'application/octet-stream' }), filename);
              } catch (err) {
                console.error('Download error:', err);
                setDownloadError(err.message);
              }
            }}
            className="btn btn-primary"
          >
            <Download size={12} /> Download
          </button>
        </div>
      );
    }

    const isBinaryOrDownload = result.task_type === 'download' || 
      (output && (output.startsWith('PK\x03\x04') || output.startsWith('PK\x05\x06') || output.startsWith('%PDF') || output.startsWith('\x7fELF') || output.startsWith('MZ')));

    if (isBinaryOrDownload) {
      let payloadObj = {};
      try { payloadObj = typeof result.task_payload === 'string' ? JSON.parse(result.task_payload) : (result.task_payload || {}); } catch { /* ignore invalid JSON */ }
      const targetPath = payloadObj.path || 'exfiltrated_file';
      const filename = targetPath.split(/[\\/]/).pop() || 'file.bin';

      return (
        <div style={{ padding: '8px 10px', borderRadius: 4, background: 'var(--color-surface-raised)', border: '1px solid var(--color-border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <Download size={14} style={{ color: 'var(--color-primary)', flexShrink: 0 }} />
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--color-text-header)' }}>{filename}</div>
              <div style={{ fontSize: 10.5, fontFamily: 'var(--font-mono)', color: 'var(--color-text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{targetPath}</div>
            </div>
          </div>
          <button
            onClick={() => {
              triggerBlobDownload(new Blob([output], { type: 'application/octet-stream' }), filename);
            }}
            className="btn btn-primary"
          >
            <Download size={12} /> Download
          </button>
        </div>
      );
    }

    if (output.startsWith('SCREENSHOT:')) {
      const dataUri = output.replace('SCREENSHOT:', '');
      return (
        <div className="p-4 flex flex-col items-center">
          <img src={dataUri} alt="Exfiltrated Screenshot" className="rounded-xl border border-slate-800 shadow-2xl max-w-full hover:scale-[1.02] transition-transform cursor-zoom-in" onClick={() => window.open(dataUri)} />
        </div>
      );
    }

    try {
      const parsed = JSON.parse(output);
      return (
        <pre className="result-output">
          {JSON.stringify(parsed, null, 2)}
        </pre>
      );
    } catch {
      return (
        <pre className="result-output">
          {output}
        </pre>
      );
    }
  };

  return (
    <div className={`result-row ${expanded ? 'expanded' : ''}`}>
      <div className="result-row-header" onClick={() => setExpanded(!expanded)}>
        <div className="result-agent">
          <Monitor className="w-3.5 h-3.5 text-slate-400" />
          <span className="font-medium">{result.agent_hostname || result.agent_id.substring(0, 8)}</span>
        </div>
        <div className="result-task">
          <Terminal className="w-3.5 h-3.5 text-primary" />
          <span className="type-badge">{result.task_type}</span>
        </div>
        <div className="result-time text-slate-500 text-xs">
          {formatDistanceToNow(new Date(result.created_at), { addSuffix: true })}
        </div>
        <div className="result-status">
          <span className={`status-pill ${result.status === 'success' ? 'online' : 'offline'}`}>
            {result.status}
          </span>
        </div>
        <div className="result-toggle">
          {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </div>
      </div>
      
      {expanded && (
        <div className="result-content animate-in fade-in slide-in-from-top-2 duration-200">
          <div className="result-meta">
            <div className="meta-item">
              <span className="meta-label">Task ID:</span>
              <span className="meta-value font-mono">{result.task_id}</span>
            </div>
            <div className="meta-item">
              <span className="meta-label">Agent ID:</span>
              <span className="meta-value font-mono">{result.agent_id}</span>
            </div>
            <div className="meta-item flex-1 text-right">
              <Link to={`/agents/${result.agent_id}`} className="text-xs text-primary hover:underline flex items-center justify-end gap-1">
                View Agent <ExternalLink className="w-3 h-3" />
              </Link>
            </div>
          </div>
          <div className="result-output-container">
            <div className="output-header">
              <FileText className="w-3.5 h-3.5" />
              <span>Standard Output</span>
              <button
                type="button"
                onClick={handleHeaderDownload}
                className="ml-auto text-xs text-slate-400 hover:text-white flex items-center gap-1"
                style={{ background: 'none', border: 'none', cursor: 'pointer' }}
              >
                <Download className="w-3 h-3" /> Download
              </button>
            </div>
            {renderContent()}
            {downloadError && (
              <div style={{ marginTop: 8, padding: '6px 10px', borderRadius: 4, background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.2)', color: 'var(--color-error)', fontSize: 11 }}>
                Download failed: {downloadError}
              </div>
            )}
            {result.error && (
              <div className="result-error mt-4">
                <div className="output-header text-red-400">
                  <AlertCircle className="w-3.5 h-3.5" />
                  <span>Error Details</span>
                </div>
                <pre className="error-output">
                  {result.error}
                </pre>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

const DataPage = () => {
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  const fetchResults = async () => {
    try {
      const data = await tasksApi.resultsAll();
      setResults(data.results || []);
    } catch (err) {
      console.error('Failed to fetch results:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const init = async () => {
      await fetchResults();
    };
    init();
    const interval = setInterval(fetchResults, 10000);
    return () => clearInterval(interval);
  }, []);

  const filteredResults = results.filter(res => 
    res.task_type?.toLowerCase().includes(searchQuery.toLowerCase()) ||
    res.agent_hostname?.toLowerCase().includes(searchQuery.toLowerCase()) ||
    res.output?.toLowerCase().includes(searchQuery.toLowerCase()) ||
    res.agent_id.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="dashboard scroll-area">
      <header className="dash-header">
        <div>
          <h1 className="dash-title">Data Explorer</h1>
          <p className="dash-subtitle">Central repository for all data synchronized from endpoints</p>
        </div>
        <div className="dash-header-actions">
          <div className="dash-search">
            <Search className="dash-search-icon" />
            <input
              type="text"
              placeholder="Search data, host, or type..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="dash-search-input"
            />
          </div>
          <button 
            className="dash-notif-btn ml-2" 
            onClick={() => { setLoading(true); fetchResults(); }}
            title="Refresh"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </header>

      <section className="results-container mt-6">
        {loading && results.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-slate-500">
            <RefreshCw className="w-8 h-8 animate-spin mb-4" />
            <p>Loading records...</p>
          </div>
        ) : filteredResults.length === 0 ? (
          <div className="dash-empty">
            <Database className="w-12 h-12 text-slate-700 mb-4" />
            <p>No data records found</p>
          </div>
        ) : (
          <div className="results-list">
            {filteredResults.map(result => (
              <ResultRow key={result.id} result={result} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

export default DataPage;
