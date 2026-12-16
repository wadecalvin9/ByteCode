const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const { execFile, execFileSync } = require('child_process');
const { verifyToken } = require('../middleware/auth');
const socksManager = require('../utils/socksManager');

const CONFIG_PATH = path.join(path.dirname(process.env.DB_PATH || './data/bytecode.db'), 'tools_config.json');

const TOOL_CATALOG = [
  {
    id: 'nmap',
    name: 'Nmap',
    category: 'Network',
    description: 'Port discovery, service fingerprinting, and NSE scripting. Supports TCP CONNECT scanning through SOCKS5.',
    binary: 'nmap',
    wingetId: 'Insecure.Nmap',
    aptPkg: 'nmap',
    winPaths: [
      'C:\\Program Files (x86)\\Nmap\\nmap.exe',
      'C:\\Program Files\\Nmap\\nmap.exe',
    ],
    socksSupported: true,
    defaultArgs: ['-sT', '-Pn', '--top-ports', '20', '127.0.0.1'],
    socksArgsPrefix: (port) => ['--proxies', `socks4://127.0.0.1:${port}`],
  },
  {
    id: 'tshark',
    name: 'TShark',
    category: 'Packet Analysis',
    description: 'CLI packet analyzer for inspecting exfiltrated .pcap / .pcapng captures directly from ByteCode.',
    binary: 'tshark',
    wingetId: 'WiresharkFoundation.Wireshark',
    aptPkg: 'tshark',
    winPaths: ['C:\\Program Files\\Wireshark\\tshark.exe'],
    socksSupported: false,
    defaultArgs: ['-v'],
  },
  {
    id: 'wireshark',
    name: 'Wireshark',
    category: 'Packet Analysis',
    description: 'Full GUI protocol analyzer for deep inspection of captured network traces.',
    binary: 'wireshark',
    wingetId: 'WiresharkFoundation.Wireshark',
    aptPkg: 'wireshark',
    winPaths: ['C:\\Program Files\\Wireshark\\Wireshark.exe'],
    socksSupported: false,
    guiOnly: true,
    defaultArgs: [],
  },
  {
    id: 'nuclei',
    name: 'Nuclei',
    category: 'Scanning',
    description: 'Template-based vulnerability scanner with native SOCKS5 proxy support for internal web targets.',
    binary: 'nuclei',
    goInstall: 'github.com/projectdiscovery/nuclei/v3/cmd/nuclei@latest',
    socksSupported: true,
    defaultArgs: ['-version'],
    socksArgsPrefix: (port) => ['-proxy', `socks5://127.0.0.1:${port}`],
  },
  {
    id: 'ffuf',
    name: 'ffuf',
    category: 'Scanning',
    description: 'Fast web fuzzer for directory and endpoint discovery through the SOCKS5 pivot.',
    binary: 'ffuf',
    wingetId: 'ffuf.ffuf',
    goInstall: 'github.com/ffuf/ffuf/v2@latest',
    socksSupported: true,
    defaultArgs: ['-V'],
    socksArgsPrefix: (port) => ['-x', `socks5://127.0.0.1:${port}`],
  },
  {
    id: 'netexec',
    name: 'NetExec (nxc)',
    category: 'AD & Lateral',
    description: 'Network service exploitation and Active Directory enumeration suite (SMB, WinRM, LDAP).',
    binary: 'nxc',
    pipxPkg: 'git+https://github.com/Pennyw0rth/NetExec',
    socksSupported: true,
    defaultArgs: ['--version'],
  },
  {
    id: 'impacket',
    name: 'Impacket',
    category: 'AD & Lateral',
    description: 'Python collection of network protocol tools (secretsdump, psexec, wmiexec) for lateral movement.',
    binary: 'impacket-secretsdump',
    pipxPkg: 'impacket',
    socksSupported: true,
    defaultArgs: ['-h'],
  },
  {
    id: 'proxychains',
    name: 'ProxyChains',
    category: 'Pivoting',
    description: 'Forces any TCP tool through ByteCode’s 127.0.0.1:1080 SOCKS5 tunnel.',
    binary: 'proxychains4',
    aptPkg: 'proxychains4',
    socksSupported: false,
    defaultArgs: ['-h'],
  },
];

function loadCustomConfig() {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    }
  } catch {
    // ignore corrupt config
  }
  return {};
}

function saveCustomConfig(cfg) {
  const dir = path.dirname(CONFIG_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2));
}

function hasCommand(cmd) {
  try {
    const locator = process.platform === 'win32' ? 'where.exe' : 'which';
    execFileSync(locator, [cmd], { timeout: 2000, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function findPythonExe() {
  for (const name of ['python', 'python3', 'py']) {
    if (hasCommand(name)) return name;
  }
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    const winApps = path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WindowsApps', 'python.exe');
    if (fs.existsSync(winApps)) return winApps;

    const pyProg = path.join(process.env.LOCALAPPDATA, 'Programs', 'Python');
    if (fs.existsSync(pyProg)) {
      try {
        for (const sub of fs.readdirSync(pyProg)) {
          const candidate = path.join(pyProg, sub, 'python.exe');
          if (fs.existsSync(candidate)) return candidate;
        }
      } catch {
        // ignore
      }
    }
  }
  return null;
}

function resolveBinary(tool, customCfg) {
  const custom = customCfg[tool.id];
  if (custom && fs.existsSync(custom)) {
    return custom;
  }

  if (process.platform === 'win32' && Array.isArray(tool.winPaths)) {
    for (const p of tool.winPaths) {
      if (fs.existsSync(p)) return p;
    }
  }

  // Check GOPATH/bin (for tools installed via `go install`)
  const goBinDir = process.env.GOPATH
    ? path.join(process.env.GOPATH, 'bin')
    : path.join(require('os').homedir(), 'go', 'bin');
  const goBinPath = path.join(goBinDir, process.platform === 'win32' ? `${tool.binary}.exe` : tool.binary);
  if (fs.existsSync(goBinPath)) {
    return goBinPath;
  }

  // Check ~/.local/bin and Python user Scripts directories (pip / pipx)
  const home = require('os').homedir();
  const exeSuffix = process.platform === 'win32' ? '.exe' : '';
  const localBin = path.join(home, '.local', 'bin', `${tool.binary}${exeSuffix}`);
  if (fs.existsSync(localBin)) return localBin;

  if (process.platform === 'win32') {
    const pyRoots = [
      process.env.APPDATA && path.join(process.env.APPDATA, 'Python'),
      process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs', 'Python'),
    ].filter(Boolean);

    for (const root of pyRoots) {
      if (!fs.existsSync(root)) continue;
      try {
        for (const sub of fs.readdirSync(root)) {
          const candidate = path.join(root, sub, 'Scripts', `${tool.binary}${exeSuffix}`);
          if (fs.existsSync(candidate)) return candidate;
        }
      } catch {
        // ignore
      }
    }

    if (process.env.LOCALAPPDATA) {
      const pkgsDir = path.join(process.env.LOCALAPPDATA, 'Packages');
      if (fs.existsSync(pkgsDir)) {
        try {
          for (const pkg of fs.readdirSync(pkgsDir)) {
            if (!pkg.startsWith('PythonSoftwareFoundation.Python.')) continue;
            const localPkgs = path.join(pkgsDir, pkg, 'LocalCache', 'local-packages');
            if (!fs.existsSync(localPkgs)) continue;
            for (const pyVer of fs.readdirSync(localPkgs)) {
              const candidate = path.join(localPkgs, pyVer, 'Scripts', `${tool.binary}${exeSuffix}`);
              if (fs.existsSync(candidate)) return candidate;
            }
          }
        } catch {
          // ignore
        }
      }
    }
  }
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    const exeName = `${tool.binary}.exe`;
    const wingetLink = path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links', exeName);
    if (fs.existsSync(wingetLink)) return wingetLink;

    const pkgRoot = path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Packages');
    if (fs.existsSync(pkgRoot)) {
      try {
        const dirs = fs.readdirSync(pkgRoot);
        for (const d of dirs) {
          if (tool.wingetId && !d.toLowerCase().startsWith(tool.wingetId.toLowerCase())) continue;
          const candidate = path.join(pkgRoot, d, exeName);
          if (fs.existsSync(candidate)) return candidate;
        }
      } catch {
        // ignore read errors
      }
    }
  }

  try {
    const locator = process.platform === 'win32' ? 'where.exe' : 'which';
    const out = execFileSync(locator, [tool.binary], { encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] });
    const first = out.split(/\r?\n/).map((s) => s.trim()).find(Boolean);
    if (first && fs.existsSync(first)) return first;
  } catch {
    // not on PATH
  }

  return null;
}

function parseArgString(str) {
  const args = [];
  let current = '';
  let quote = null;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (quote) {
      if (ch === quote) quote = null;
      else current += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (current) { args.push(current); current = ''; }
    } else {
      current += ch;
    }
  }
  if (current) args.push(current);
  return args;
}

/**
 * GET /api/tools
 * List all catalog tools and their detected installation status
 */
router.get('/', verifyToken, (req, res) => {
  const customCfg = loadCustomConfig();
  const socks = socksManager.getStatus();

  const tools = TOOL_CATALOG.map((tool) => {
    const resolvedPath = resolveBinary(tool, customCfg);
    return {
      id: tool.id,
      name: tool.name,
      category: tool.category,
      description: tool.description,
      binary: tool.binary,
      installed: !!resolvedPath,
      resolvedPath,
      customPath: customCfg[tool.id] || '',
      canInstall: Boolean(
        (process.platform === 'win32' && tool.wingetId) ||
        tool.goInstall ||
        tool.pipxPkg
      ),
      installHint: process.platform === 'win32'
        ? (tool.wingetId
          ? `winget install -e --id ${tool.wingetId}`
          : tool.goInstall
            ? `go install ${tool.goInstall}`
            : tool.pipxPkg
              ? `pipx install ${tool.pipxPkg}`
              : 'Set binary path manually')
        : (tool.aptPkg
          ? `sudo apt install ${tool.aptPkg}`
          : tool.goInstall
            ? `go install ${tool.goInstall}`
            : tool.pipxPkg
              ? `pipx install ${tool.pipxPkg}`
              : 'Install via package manager'),
      socksSupported: !!tool.socksSupported,
      guiOnly: !!tool.guiOnly,
      defaultArgs: (tool.defaultArgs || []).join(' '),
    };
  });

  res.json({ tools, socks });
});

/**
 * POST /api/tools/config
 * Save custom executable path for a tool
 */
router.post('/config', verifyToken, (req, res) => {
  const { id, customPath } = req.body;
  const tool = TOOL_CATALOG.find((t) => t.id === id);
  if (!tool) return res.status(404).json({ error: 'Unknown tool' });

  const cfg = loadCustomConfig();
  if (!customPath || !customPath.trim()) {
    delete cfg[id];
  } else {
    cfg[id] = customPath.trim();
  }
  saveCustomConfig(cfg);
  res.json({ ok: true, resolvedPath: resolveBinary(tool, cfg) });
});

/**
 * POST /api/tools/install
 * Install a catalog tool using winget or pipx
 */
router.post('/install', verifyToken, (req, res) => {
  const { id } = req.body;
  const tool = TOOL_CATALOG.find((t) => t.id === id);
  if (!tool) return res.status(404).json({ error: 'Unknown tool' });

  let bin = null;
  let args = [];
  const env = { ...process.env };

  if (process.platform === 'win32' && tool.wingetId) {
    bin = 'winget';
    args = ['install', '-e', '--id', tool.wingetId, '--accept-package-agreements', '--accept-source-agreements'];
  } else if (tool.goInstall) {
    bin = 'go';
    args = ['install', tool.goInstall];
    env.CGO_ENABLED = '0';
  } else if (tool.pipxPkg) {
    if (hasCommand('pipx')) {
      bin = 'pipx';
      args = ['install', tool.pipxPkg];
    } else if (hasCommand('pip')) {
      bin = 'pip';
      args = ['install', '--user', tool.pipxPkg];
    } else {
      const pyExe = findPythonExe();
      if (!pyExe) {
        return res.status(400).json({ error: 'Neither pipx nor pip/python was found on PATH.' });
      }
      bin = pyExe;
      args = ['-m', 'pip', 'install', '--user', tool.pipxPkg];
    }
  } else {
    return res.status(400).json({ error: 'Automated install is not supported for this tool on this OS. Set its binary path manually.' });
  }

  execFile(bin, args, { env, timeout: 300000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
    const output = [stdout, stderr].filter(Boolean).join('\n');
    const alreadyInstalled = /already installed|no available upgrade found/i.test(output);
    if (err && !alreadyInstalled) {
      const detail = output.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).slice(-3).join(' | ');
      const avHint = /Errno 22|Access is denied|WinError 5|virus/i.test(output)
        ? ' (Blocked by Windows Defender / AV — add an exclusion for your Python/ByteCode tools directory or run in WSL/Linux)'
        : /Microsoft Visual C\+\+ 14\.0 or greater is required/i.test(output)
          ? ' (Missing MSVC Build Tools for Python 3.15 C-extension wheels — install Microsoft C++ Build Tools, use Python 3.12/3.13, or set a prebuilt binary path via Set Path)'
          : '';
      return res.status(500).json({
        error: (detail ? `${err.message} (${detail})` : err.message) + avHint,
        output,
      });
    }
    const cfg = loadCustomConfig();
    res.json({
      ok: true,
      output,
      resolvedPath: resolveBinary(tool, cfg),
    });
  });
});

/**
 * POST /api/tools/run
 * Execute an installed catalog tool safely via execFile
 */
router.post('/run', verifyToken, (req, res) => {
  const { id, args: rawArgs = '', useSocks = false } = req.body;
  const tool = TOOL_CATALOG.find((t) => t.id === id);
  if (!tool) return res.status(404).json({ error: 'Unknown tool' });

  const cfg = loadCustomConfig();
  const resolved = resolveBinary(tool, cfg);
  if (!resolved) {
    return res.status(400).json({ error: `${tool.name} is not installed or not found on PATH.` });
  }

  const parsedArgs = parseArgString(String(rawArgs || ''));
  const socks = socksManager.getStatus();
  let finalArgs = parsedArgs;
  const env = { ...process.env };

  if (useSocks && tool.socksSupported) {
    if (typeof tool.socksArgsPrefix === 'function') {
      finalArgs = [...tool.socksArgsPrefix(socks.port), ...parsedArgs];
    }
    env.ALL_PROXY = `socks5://127.0.0.1:${socks.port}`;
  }

  if (tool.guiOnly) {
    const child = execFile(resolved, finalArgs, { env });
    child.unref();
    return res.json({ ok: true, output: `Launched ${tool.name} (${resolved})` });
  }

  execFile(resolved, finalArgs, { env, timeout: 60000, maxBuffer: 2 * 1024 * 1024 }, (err, stdout, stderr) => {
    const output = [stdout, stderr].filter(Boolean).join('\n');
    if (err && !output) {
      return res.status(500).json({ error: err.message });
    }
    res.json({
      ok: !err,
      exitCode: err ? err.code : 0,
      command: `${path.basename(resolved)} ${finalArgs.join(' ')}`,
      output: output || '(no output)',
    });
  });
});

module.exports = router;
