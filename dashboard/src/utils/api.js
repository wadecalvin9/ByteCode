export const API_BASE = window.location.hostname === 'localhost' && window.location.port === '5173' 
  ? 'http://localhost:47101/api' 
  : '/api';

export const apiFetch = async (endpoint, options = {}) => {
  const token = localStorage.getItem('bytecode_token');
  
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
    ...options.headers,
  };

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), options.timeout || 25000);

  try {
    const response = await fetch(`${API_BASE}${endpoint}`, {
      ...options,
      headers,
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (response.status === 401 || response.status === 403) {
      if (!endpoint.includes('/auth/login')) {
        localStorage.removeItem('bytecode_token');
        window.location.href = '/login';
      }
    }

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.error || 'API Request Failed');
    }

    return await response.json();
  } catch (err) {
    clearTimeout(timeoutId);
    if (err.name === 'AbortError') {
      throw new Error('API Request Timed Out');
    }
    throw err;
  }
};

export const authApi = {
  login: (username, password) => apiFetch('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  }),
  me: () => apiFetch('/auth/me'),
  changePassword: (oldPassword, newPassword) => apiFetch('/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ oldPassword, newPassword }),
  }),
};

export const agentsApi = {
  list: () => apiFetch('/agents'),
  get: (id) => apiFetch(`/agents/${id}`),
  kill: (id) => apiFetch(`/agents/${id}`, { method: 'DELETE' }),
  purge: (id) => apiFetch(`/agents/purge/${id}`, { method: 'POST' }),
  updateMetadata: (id, metadata) => apiFetch(`/agents/${id}/metadata`, {
    method: 'PATCH',
    body: JSON.stringify({ metadata }),
  }),
  socksStatus: () => apiFetch('/agents/socks'),
  setSocksTarget: (agent_id) => apiFetch('/agents/socks', {
    method: 'POST',
    body: JSON.stringify({ agent_id }),
  }),
};

export const tasksApi = {
  create: (agent_id, type, payload) => apiFetch('/tasks', {
    method: 'POST',
    body: JSON.stringify({ agent_id, type, payload }),
  }),
  list: (agentId) => apiFetch(`/tasks/${agentId}`),
  listAll: () => apiFetch('/tasks'),
  results: (agentId) => apiFetch(`/tasks/results/${agentId}`),
  resultsAll: () => apiFetch('/tasks/results'),
  download: (agentId, filename) => fetch(`${API_BASE}/tasks/download/${encodeURIComponent(agentId)}/${encodeURIComponent(filename)}`, {
    headers: {
      'Authorization': `Bearer ${localStorage.getItem('bytecode_token')}`
    }
  }),
};

export const triggerBlobDownload = (blob, filename) => {
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.style.display = 'none';
  a.href = url;
  a.download = filename || 'download.bin';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => window.URL.revokeObjectURL(url), 10000);
};

export const payloadsApi = {
  config: () => apiFetch('/payloads/config'),
  generate: (config) => apiFetch('/payloads/generate', {
    method: 'POST',
    body: JSON.stringify(config),
    timeout: 120000,
  }),
};

export const toolsApi = {
  list: () => apiFetch('/tools'),
  setConfig: (id, customPath) => apiFetch('/tools/config', {
    method: 'POST',
    body: JSON.stringify({ id, customPath }),
  }),
  install: (id) => apiFetch('/tools/install', {
    method: 'POST',
    body: JSON.stringify({ id }),
    timeout: 300000,
  }),
  run: (id, args, useSocks) => apiFetch('/tools/run', {
    method: 'POST',
    body: JSON.stringify({ id, args, useSocks }),
    timeout: 65000,
  }),
};
