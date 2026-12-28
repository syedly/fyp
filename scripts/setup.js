// One-command setup for Feham (used by `npm run setup`), on Windows, macOS and Linux:
//   1. installs the Node packages of the root, the server and the client;
//   2. creates the AI engine's Python 3.12 venv (if it doesn't exist yet) and installs its packages;
//   3. copies each missing .env file from its .env.example.
// Safe to run again: it never overwrites a .env file, keeps an existing venv, and npm/pip skip
// whatever is already installed. Pass --skip-python to do only the Node part.
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const aiDir = path.join(root, 'ai-engine');
const isWin = process.platform === 'win32';
const venvPython = isWin
  ? path.join(aiDir, 'venv', 'Scripts', 'python.exe')
  : path.join(aiDir, 'venv', 'bin', 'python');
const skipPython = process.argv.includes('--skip-python');
const failures = [];

function heading(text) {
  console.log(`\n[setup] ${text}`);
}

function run(cmd, args, cwd) {
  const result = spawnSync(cmd, args, { cwd, stdio: 'inherit' });
  return !result.error && result.status === 0;
}

// Run npm through the same npm that started this script when possible (no shell needed),
// otherwise through the shell so `npm` / `npm.cmd` is found on PATH.
function npm(args, cwd) {
  const npmCli = process.env.npm_execpath;
  if (npmCli && /\.c?js$/.test(npmCli)) return run(process.execPath, [npmCli, ...args], cwd);
  const result = spawnSync(`npm ${args.join(' ')}`, { cwd, stdio: 'inherit', shell: true });
  return !result.error && result.status === 0;
}

// The README asks for Python 3.12 (newer versions may fail to install some packages).
function findPython312() {
  const candidates = isWin
    ? [['py', ['-3.12']], ['python3.12', []], ['python', []]]
    : [['python3.12', []], ['python3', []], ['python', []]];
  for (const [cmd, pre] of candidates) {
    const probe = spawnSync(cmd, [...pre, '-c', 'import sys; print("%d.%d" % sys.version_info[:2])'], { encoding: 'utf8' });
    if (!probe.error && probe.status === 0 && probe.stdout.trim() === '3.12') return [cmd, pre];
  }
  return null;
}

// 1. Node packages
for (const dir of ['.', 'server', 'client']) {
  const label = dir === '.' ? 'root' : dir;
  heading(`Installing Node packages: ${label}`);
  if (!npm(['install'], path.join(root, dir))) failures.push(`npm install (${label})`);
}

// 2. AI engine venv + Python packages
if (skipPython) {
  heading('Skipping the AI engine (--skip-python)');
} else {
  if (fs.existsSync(venvPython)) {
    heading('AI engine venv already exists, keeping it');
  } else {
    heading('Creating the AI engine venv (Python 3.12)');
    const python = findPython312();
    if (!python) {
      console.error('[setup] Python 3.12 was not found. Install it, then run `npm run setup` again.');
      console.error(isWin ? '[setup] Check with: py -3.12 --version' : '[setup] Check with: python3.12 --version');
      failures.push('AI engine venv (Python 3.12 not found)');
    } else if (!run(python[0], [...python[1], '-m', 'venv', 'venv'], aiDir)) {
      failures.push('AI engine venv');
    }
  }
  if (fs.existsSync(venvPython)) {
    heading('Installing AI engine Python packages');
    if (!run(venvPython, ['-m', 'pip', 'install', '-r', 'requirements.txt'], aiDir)) failures.push('pip install (ai-engine)');
  }
}

// 3. .env files (never overwritten)
heading('Checking .env files');
const createdEnv = [];
for (const dir of ['server', 'ai-engine', 'client']) {
  const envFile = path.join(root, dir, '.env');
  const example = path.join(root, dir, '.env.example');
  if (fs.existsSync(envFile)) {
    console.log(`[setup]   ${dir}/.env exists, left unchanged`);
  } else if (fs.existsSync(example)) {
    fs.copyFileSync(example, envFile);
    createdEnv.push(`${dir}/.env`);
    console.log(`[setup]   ${dir}/.env created from .env.example`);
  }
}

// Summary
console.log('');
if (createdEnv.length) {
  console.log(`[setup] Fill in the new file(s) before starting: ${createdEnv.join(', ')}`);
  console.log('[setup] (see README, "Environment variables"; JWT_SECRET must be the same in server/.env and ai-engine/.env)');
}
if (failures.length) {
  console.error(`[setup] Finished with problems: ${failures.join('; ')}`);
  process.exit(1);
}
console.log('[setup] All set. Start everything with: npm run dev   (or: npm start)');
