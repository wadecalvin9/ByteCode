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
} from 'lucide-react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import CommandPalette from './CommandPalette';
import { agentsApi, tasksApi } from '../utils/api';

const NavItem = ({ icon, label, path, isActive, disabled }) => {
  const Icon = icon;
  return (
    <Link
      to={disabled ? '#' : path}
      className={`sidebar-icon-btn ${isActive ? 'active' : ''} ${disabled ? 'disabled' : ''}`}
      title={label}
    >
      <Icon size={15} strokeWidth={isActive ? 2.2 : 1.8} />
      <span className="sidebar-icon-label">{label}</span>
    </Link>
  );
};

const Sidebar = ({ children }) => {
  const navigate  = useNavigate();
  const location  = useLocation();
  const [isMaximized, setIsMaximized] = React.useState(false);
  const [paletteOpen, setPaletteOpen] = React.useState(false);
  const [statusInfo, setStatusInfo] = React.useState({ online: true, activeAgents: 0, totalAgents: 0, pendingTasks: 0 });
  const isElectron = typeof window !== 'undefined' && !!window.electronAPI?.isElectron;

  React.useEffect(() => {
    if (!isElectron) return;
    window.electronAPI.isMaximized?.().then(setIsMaximized).catch(() => {});
  }, [isElectron]);

  React.useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  React.useEffect(() => {
    let active = true;
    const pollStatus = async () => {
      try {
        const [aData, tData] = await Promise.all([agentsApi.list(), tasksApi.listAll()]);
        if (!active) return;
        const stats = aData.stats || {};
        const tStats = tData.stats || {};
        setStatusInfo({
          online: true,
          activeAgents: stats.active ?? 0,
          totalAgents: stats.total ?? 0,
          pendingTasks: tStats.pending ?? 0,
        });
      } catch {
        if (active) setStatusInfo((prev) => ({ ...prev, online: false }));
      }
    };
    pollStatus();
    const id = setInterval(pollStatus, 10000);
    return () => { active = false; clearInterval(id); };
  }, []);

  const routeTitles = {
    '/': 'Overview',
    '/agents': 'Endpoints',
    '/payloads': 'Payload Builder',
    '/tasks': 'Task Manager',
    '/network': 'Network Map',
    '/data': 'Data Explorer',
    '/settings': 'Settings',
  };
  const currentSection = Object.entries(routeTitles).find(([p]) =>
    p === '/' ? location.pathname === '/' : location.pathname.startsWith(p)
  )?.[1] || 'Console';

  const operatorRaw = localStorage.getItem('bytecode_user');
  const operator = operatorRaw ? JSON.parse(operatorRaw) : null;
  const username  = operator?.username || 'operator';
  const initials  = username.slice(0, 2).toUpperCase();

  const handleLogout = () => {
    localStorage.removeItem('bytecode_token');
    localStorage.removeItem('bytecode_user');
    navigate('/login');
  };

  const topNav = [
    { icon: LayoutDashboard, label: 'Overview',        path: '/'        },
    { icon: Users,           label: 'Endpoints',       path: '/agents'  },
    { icon: Cpu,             label: 'Payload Builder', path: '/payloads'},
    { icon: Terminal,        label: 'Task Manager',    path: '/tasks'   },
    { icon: Globe,           label: 'Network Map',     path: '/network' },
    { icon: Database,        label: 'Data Explorer',   path: '/data'    },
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
        <aside className="icon-sidebar">
          {/* Logo */}
          <div className="sidebar-header">
            <div className="sidebar-logo-icon">
              <Layers size={12} color="#fff" strokeWidth={2.2} />
            </div>
            <div>
              <div className="sidebar-logo-text">ByteCode</div>
              <div className="sidebar-logo-sub">Desktop Console</div>
            </div>
          </div>

        {/* Navigation */}
        <div className="sidebar-section">
          <div className="sidebar-section-label">Navigation</div>
          <nav className="sidebar-nav">
            {topNav.map((item) => (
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

          <div className="sidebar-section-label" style={{ marginTop: 20 }}>System</div>
          <nav className="sidebar-nav">
            <NavItem
              icon={Settings}
              label="Settings"
              path="/settings"
              isActive={location.pathname === '/settings'}
            />
          </nav>
        </div>

        {/* Operator Footer */}
        <div className="sidebar-bottom">
          <div className="sidebar-operator">
            <div className="sidebar-operator-avatar">{initials}</div>
            <div style={{ flex: 1, overflow: 'hidden' }}>
              <div className="sidebar-operator-name">{username}</div>
              <div className="sidebar-operator-role">Operator</div>
            </div>
          </div>
          <button
            onClick={handleLogout}
            className="sidebar-icon-btn logout"
            title="Logout"
            style={{ marginTop: 2 }}
          >
            <LogOut size={14} strokeWidth={1.8} />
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
