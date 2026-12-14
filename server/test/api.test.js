const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SERVER_ENTRY = path.join(__dirname, '../src/index.js');
const TEST_PORT = 3299;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

async function waitForHealth(timeoutMs = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE_URL}/api/health`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Server did not become healthy in time');
}

test('Server API lifecycle: auth, register, beacon, tasks, terminate', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bytecode-test-'));
  const dbPath = path.join(tmpDir, 'test.db');

  const proc = spawn(process.execPath, [SERVER_ENTRY], {
    env: { ...process.env, PORT: String(TEST_PORT), DB_PATH: dbPath, SOCKS_PORT: '0' },
    stdio: 'ignore',
  });

  t.after(() => {
    proc.kill();
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore Windows SQLite handle cleanup delay
    }
  });

  await waitForHealth();

  // 1. Health check
  const healthRes = await fetch(`${BASE_URL}/api/health`);
  assert.equal(healthRes.status, 200);
  const health = await healthRes.json();
  assert.equal(health.status, 'operational');

  // 2. Auth login (invalid & valid)
  const badLogin = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'wrong' }),
  });
  assert.equal(badLogin.status, 401);

  const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'bytecode' }),
  });
  assert.equal(loginRes.status, 200);
  const { token } = await loginRes.json();
  assert.ok(token);

  // 3. Agent registration
  const regRes = await fetch(`${BASE_URL}/api/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ hostname: 'test-node', os: 'windows', arch: 'amd64', pid: 1234 }),
  });
  assert.equal(regRes.status, 201);
  const { agent_id, api_key } = await regRes.json();
  assert.ok(agent_id && api_key);

  // 4. Queue task & pick up via beacon
  const taskRes = await fetch(`${BASE_URL}/api/tasks`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ agent_id, type: 'pwd', payload: {} }),
  });
  assert.equal(taskRes.status, 201);

  const beaconRes = await fetch(`${BASE_URL}/api/beacon`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Agent-Key': api_key },
    body: '{}',
  });
  assert.equal(beaconRes.status, 200);
  const beaconData = await beaconRes.json();
  assert.equal(beaconData.task.type, 'pwd');

  // 5. Submit result
  const resultRes = await fetch(`${BASE_URL}/api/result`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Agent-Key': api_key },
    body: JSON.stringify({ task_id: beaconData.task.id, output: 'C:\\Users\\test', status: 'success' }),
  });
  assert.equal(resultRes.status, 200);

  // 6. Terminate agent & verify 403 on next beacon
  const killRes = await fetch(`${BASE_URL}/api/agents/${agent_id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(killRes.status, 200);

  const postKillBeacon = await fetch(`${BASE_URL}/api/beacon`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Agent-Key': api_key },
    body: '{}',
  });
  assert.equal(postKillBeacon.status, 403);
});
