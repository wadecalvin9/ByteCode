import React, { useEffect, useState, useRef, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Search,
  LayoutDashboard,
  Users,
  Cpu,
  Terminal,
  Globe,
  Database,
  Settings,
  Monitor,
  CornerDownLeft,
  Wrench,
} from 'lucide-react';
import { agentsApi } from '../utils/api';

const NAV_COMMANDS = [
  { id: 'nav-overview',  label: 'Go to Overview',        category: 'Navigation', path: '/',         icon: LayoutDashboard },
  { id: 'nav-agents',    label: 'Go to Endpoints',       category: 'Navigation', path: '/agents',   icon: Users },
  { id: 'nav-payloads',  label: 'Go to Payload Builder', category: 'Navigation', path: '/payloads', icon: Cpu },
  { id: 'nav-tasks',     label: 'Go to Task Manager',    category: 'Navigation', path: '/tasks',    icon: Terminal },
  { id: 'nav-network',   label: 'Go to Network Map',     category: 'Navigation', path: '/network',  icon: Globe },
  { id: 'nav-tools',     label: 'Go to Tools & Marketplace', category: 'Navigation', path: '/tools', icon: Wrench },
  { id: 'nav-data',      label: 'Go to Data Explorer',   category: 'Navigation', path: '/data',     icon: Database },
  { id: 'nav-settings',  label: 'Go to Settings',        category: 'Navigation', path: '/settings', icon: Settings },
];

const CommandPalette = ({ open, onClose }) => {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [agents, setAgents] = useState([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    agentsApi.list()
      .then((data) => { if (active) setAgents(data.agents || []); })
      .catch(() => {});
    const timer = setTimeout(() => inputRef.current?.focus(), 10);
    return () => { active = false; clearTimeout(timer); };
  }, [open]);

  const items = useMemo(() => {
    const agentItems = agents.map((a) => ({
      id: `agent-${a.id}`,
      label: `${a.hostname} (${a.os}/${a.arch})`,
      sub: a.id.slice(0, 8),
      online: a.connection_status === 'online',
      category: 'Endpoints',
      path: `/agents/${a.id}`,
      icon: Monitor,
    }));
    const all = [...agentItems, ...NAV_COMMANDS];
    const q = query.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        (item.sub && item.sub.toLowerCase().includes(q))
    );
  }, [agents, query]);

  const safeIndex = items.length === 0 ? 0 : Math.min(selectedIndex, items.length - 1);

  const runItem = (item) => {
    if (!item) return;
    navigate(item.path);
    setQuery('');
    setSelectedIndex(0);
    onClose();
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (items.length > 0) setSelectedIndex((safeIndex + 1) % items.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (items.length > 0) setSelectedIndex((safeIndex - 1 + items.length) % items.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      runItem(items[safeIndex]);
    }
  };

  if (!open) return null;

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 10000,
        background: 'rgba(4, 6, 10, 0.72)',
        backdropFilter: 'blur(2px)',
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'center',
        paddingTop: '14vh',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        style={{
          width: 520,
          maxWidth: '92vw',
          background: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
          borderRadius: 6,
          boxShadow: '0 20px 50px rgba(0, 0, 0, 0.65)',
          overflow: 'hidden',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '0 12px', height: 40, borderBottom: '1px solid var(--color-border)' }}>
          <Search size={13} style={{ color: 'var(--color-text-muted)', flexShrink: 0 }} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setSelectedIndex(0); }}
            placeholder="Jump to endpoint or view..."
            style={{
              flex: 1,
              background: 'transparent',
              border: 'none',
              outline: 'none',
              color: 'var(--color-text-header)',
              fontSize: 12.5,
              fontFamily: 'var(--font-sans)',
            }}
          />
          <kbd style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--color-text-dim)', padding: '1px 5px', border: '1px solid var(--color-border)', borderRadius: 3 }}>
            ESC
          </kbd>
        </div>

        <div style={{ maxHeight: 320, overflowY: 'auto', padding: 4 }}>
          {items.length === 0 ? (
            <div style={{ padding: '24px 12px', textAlign: 'center', fontSize: 11.5, color: 'var(--color-text-muted)' }}>
              No matching commands or endpoints
            </div>
          ) : (
            items.map((item, idx) => {
              const Icon = item.icon;
              const active = idx === safeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => runItem(item)}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '6px 10px',
                    border: 'none',
                    borderRadius: 4,
                    background: active ? 'rgba(59, 130, 246, 0.14)' : 'transparent',
                    color: active ? 'var(--color-text-header)' : 'var(--color-text)',
                    cursor: 'pointer',
                    textAlign: 'left',
                    fontSize: 12,
                    fontFamily: 'var(--font-sans)',
                  }}
                >
                  <Icon size={13} style={{ color: active ? 'var(--color-primary)' : 'var(--color-text-muted)', flexShrink: 0 }} />
                  <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.label}</span>
                  {item.sub && (
                    <span style={{ fontSize: 10.5, fontFamily: 'var(--font-mono)', color: item.online ? 'var(--color-success)' : 'var(--color-text-dim)' }}>
                      {item.sub}
                    </span>
                  )}
                  <span style={{ fontSize: 10, color: 'var(--color-text-dim)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    {item.category}
                  </span>
                  {active && <CornerDownLeft size={11} style={{ color: 'var(--color-primary)' }} />}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

export default CommandPalette;
