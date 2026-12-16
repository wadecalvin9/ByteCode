import React from 'react';
import {
  LayoutDashboard,
  Settings,
  Users,
  Cpu,
  Terminal,
  Globe,
  Database,
  LogOut,
  Layers,
  Minus,
  Square,
  Copy,
  X,
  Search,
  PanelLeftClose,
  PanelLeftOpen,
  Wrench,
} from 'lucide-react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import CommandPalette from './CommandPalette';
import { agentsApi, tasksApi } from '../utils/api';
import { useOperatorEvents } from '../utils/useOperatorEvents';

const NavItem = ({ icon, label, path, isActive, disabled, badge }) => {
  const Icon = icon;
  return (
    <Link
      to={disabled ? '#' : path}
      className={`sidebar-icon-btn ${isActive ? 'active' : ''} ${disabled ? 'disabled' : ''}`}
      title={label}
    >
      <Icon size={14} strokeWidth={isActive ? 2.1 : 1.75} />
      <span className="sidebar-icon-label">{label}</span>
      {badge !== undefined && badge > 0 && (
        <span className="sidebar-badge">{badge}</span>
      )}
    </Link>
  );
};

const Sidebar = ({ children }) => {
  const navigate  = useNavigate();
  const location  = useLocation();
  const [isMaximized, setIsMaximized] = React.useState(false);
  const [paletteOpen, setPaletteOpen] = React.useState(false);
  const [collapsed, setCollapsed] = React.useState(() => localStorage.getItem('bytecode_sidebar_collapsed') === '1');
  const [statusInfo, setStatusInfo] = React.useState({ online: true, activeAgents: 0, totalAgents: 0, pendingTasks: 0 });
  const isElectron = typeof window !== 'undefined' && !!window.electronAPI?.isElectron;

  const toggleCollapsed = React.useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem('bytecode_sidebar_collapsed', next ? '1' : '0');
      return next;
    });
  }, []);

  React.useEffect(() => {
    if (!isElectron) return;
    window.electronAPI.isMaximized?.().then(setIsMaximized).catch(() => {});
  }, [isElectron]);

  React.useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      } else if ((e.ctrlKey || e.metaKey) && e.key === '\\') {
        e.preventDefault();
        toggleCollapsed();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleCollapsed]);

  const refreshStatus = React.useCallback(async () => {
    try {
      const [aData, tData] = await Promise.all([agentsApi.list(), tasksApi.listAll()]);
      const stats = aData.stats || {};
      const tStats = tData.stats || {};
      setStatusInfo({
        online: true,
        activeAgents: stats.active ?? 0,
        totalAgents: stats.total ?? 0,
        pendingTasks: tStats.pending ?? 0,
      });
    } catch {
      setStatusInfo((prev) => ({ ...prev, online: false }));
    }
  }, []);

  React.useEffect(() => {
    const initTimer = setTimeout(refreshStatus, 0);
    const id = setInterval(refreshStatus, 15000);
    return () => {
      clearTimeout(initTimer);
      clearInterval(id);
    };
  }, [refreshStatus]);

  useOperatorEvents(() => {
    refreshStatus();
  });

  const routeTitles = {
    '/': 'Overview',
    '/agents': 'Endpoints',
    '/payloads': 'Payload Builder',
    '/tasks': 'Task Manager',
    '/network': 'Network Map',
    '/tools': 'Tools & Marketplace',
    '/data': 'Data Explorer',
    '/settings': 'Settings',
  };
  const currentSection = Object.entries(routeTitles).find(([p]) =>
    p === '/' ? location.pathname === '/' : location.pathname.startsWith(p)
  )?.[1] || 'Console';

  const handleLogout = () => {
    localStorage.removeItem('bytecode_token');
    localStorage.removeItem('bytecode_user');
    navigate('/login');
  };

  const opsNav = [
    { icon: LayoutDashboard, label: 'Overview',      path: '/'       },
    { icon: Users,           label: 'Endpoints',     path: '/agents', badge: statusInfo.activeAgents },
    { icon: Terminal,        label: 'Task Manager',  path: '/tasks',  badge: statusInfo.pendingTasks },
    { icon: Database,        label: 'Data Explorer', path: '/data'   },
  ];

  const infraNav = [
    { icon: Cpu,    label: 'Payload Builder', path: '/payloads' },
    { icon: Globe,  label: 'Network Map',     path: '/network'  },
    { icon: Wrench, label: 'Tools',           path: '/tools'    },
  ];

  return (
    <div className="app-shell">
      {/* Desktop Title Bar */}
      <header className="desktop-titlebar">
        <div className="titlebar-left">
          <Layers size={12} style={{ color: 'var(--color-primary)' }} />
          <span className="titlebar-brand">ByteCode</span>
          <span className="titlebar-sep">/</span>
          <span>{currentSection}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, paddingRight: isElectron ? 0 : 10 }}>
          <button
            type="button"
            className="titlebar-search-btn"
            onClick={() => setPaletteOpen(true)}
            title="Command Palette (Ctrl+K)"
          >
            <Search size={10} />
            <span>Jump to...</span>
            <kbd style={{ fontSize: 9.5, fontFamily: 'var(--font-mono)', color: 'var(--color-text-dim)' }}>Ctrl+K</kbd>
          </button>
          {isElectron && (
            <div className="titlebar-controls">
            <button
              type="button"
              className="titlebar-btn"
              onClick={() => window.electronAPI.minimize()}
              title="Minimize"
            >
              <Minus size={12} />
            </button>
            <button
              type="button"
              className="titlebar-btn"
              onClick={async () => {
                await window.electronAPI.maximize();
                const max = await window.electronAPI.isMaximized?.();
                setIsMaximized(!!max);
              }}
              title={isMaximized ? 'Restore' : 'Maximize'}
            >
              {isMaximized ? <Copy size={10} /> : <Square size={10} />}
            </button>
            <button
              type="button"
              className="titlebar-btn close"
              onClick={() => window.electronAPI.close()}
              title="Close to Tray"
            >
              <X size={12} />
            </button>
          </div>
          )}
        </div>
      </header>

      <div className="app-body">
        {/* Sidebar */}
        <aside className={`icon-sidebar ${collapsed ? 'collapsed' : ''}`}>
          {/* Sidebar Header */}
          <div className="sidebar-header">
            <span className="sidebar-header-label">Workspace</span>
            <button
              type="button"
              onClick={toggleCollapsed}
              className="sidebar-collapse-btn"
              title={collapsed ? 'Expand sidebar (Ctrl+\\)' : 'Collapse sidebar (Ctrl+\\)'}
              style={collapsed ? { marginLeft: 0 } : undefined}
            >
              {collapsed ? <PanelLeftOpen size={13} /> : <PanelLeftClose size={13} />}
            </button>
          </div>

          {/* Navigation */}
          <div className="sidebar-section">
            <div className="sidebar-section-label">Operations</div>
            <nav className="sidebar-nav">
              {opsNav.map((item) => (
                <NavItem
                  key={item.path}
                  {...item}
                  isActive={
                    item.path === '/'
                      ? location.pathname === '/'
                      : location.pathname.startsWith(item.path)
                  }
                />
              ))}
            </nav>

            <div className="sidebar-section-label">Infrastructure</div>
            <nav className="sidebar-nav">
              {infraNav.map((item) => (
                <NavItem
                  key={item.path}
                  {...item}
                  isActive={location.pathname.startsWith(item.path)}
                />
              ))}
            </nav>

            <div className="sidebar-shortcuts-box" style={{ marginTop: 'auto', padding: '10px', borderRadius: 5, background: 'rgba(255,255,255,0.02)', border: '1px solid var(--color-border-muted)', display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 10.5, color: 'var(--color-text-muted)' }}>
                <span>Command Palette</span>
                <kbd style={{ fontSize: 9.5, fontFamily: 'var(--font-mono)', color: 'var(--color-text-dim)', padding: '1px 5px', border: '1px solid var(--color-border)', borderRadius: 3 }}>Ctrl+K</kbd>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 10.5, color: 'var(--color-text-muted)' }}>
                <span>Toggle Sidebar</span>
                <kbd style={{ fontSize: 9.5, fontFamily: 'var(--font-mono)', color: 'var(--color-text-dim)', padding: '1px 5px', border: '1px solid var(--color-border)', borderRadius: 3 }}>Ctrl+\</kbd>
              </div>
            </div>
          </div>

          {/* Bottom Utility Actions */}
          <div className="sidebar-bottom">
            <NavItem
              icon={Settings}
              label="Settings"
              path="/settings"
              isActive={location.pathname === '/settings'}
            />
            <button
              onClick={handleLogout}
              className="sidebar-icon-btn logout"
              title="Sign out"
            >
              <LogOut size={14} strokeWidth={1.75} />
              <span className="sidebar-icon-label">Sign out</span>
            </button>
          </div>
        </aside>

        {/* Main Content */}
        <main className="main-panel">
          {children}
        </main>
      </div>

      {/* Bottom Status Bar */}
      <footer className="desktop-statusbar">
        <div className="statusbar-group">
          <span className="statusbar-item">
            <span className={`statusbar-dot ${statusInfo.online ? '' : 'offline'}`} />
            <span>{statusInfo.online ? 'Server Online' : 'Server Unreachable'}</span>
          </span>
          <span className="statusbar-item">
            Endpoints: <strong style={{ color: 'var(--color-text-header)', fontWeight: 600 }}>{statusInfo.activeAgents}/{statusInfo.totalAgents}</strong>
          </span>
          <span className="statusbar-item">
            Queued: <strong style={{ color: 'var(--color-text-header)', fontWeight: 600 }}>{statusInfo.pendingTasks}</strong>
          </span>
        </div>
        <div className="statusbar-group">
          <span>AES-256-GCM</span>
          <span>Ctrl+K Palette</span>
        </div>
      </footer>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </div>
  );
};

export default Sidebar;
