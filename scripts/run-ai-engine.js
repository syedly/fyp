// Starts the AI engine with the venv's Python on Windows, macOS and Linux (used by `npm run dev` / `npm run dev:ai`).
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const aiDir = path.join(__dirname, '..', 'ai-engine');
const serverDir = path.join(__dirname, '..', 'server');
const serverEnvPath = path.join(serverDir, '.env');
const dotenvModulePath = path.join(serverDir, 'node_modules', 'dotenv');
const python = process.platform === 'win32'
  ? path.join(aiDir, 'venv', 'Scripts', 'python.exe')
  : path.join(aiDir, 'venv', 'bin', 'python');

if (!fs.existsSync(python)) {
  console.error(`[ai-engine] No virtual environment found at ${path.relative(process.cwd(), python)}.`);
  console.error('[ai-engine] Create it first (see README, "Setup" step 2), e.g.:');
  console.error(process.platform === 'win32'
    ? '  cd ai-engine; py -3.12 -m venv venv; .\\venv\\Scripts\\python -m pip install -r requirements.txt'
    : '  cd ai-engine && python3.12 -m venv venv && ./venv/bin/python -m pip install -r requirements.txt');
  process.exit(1);
}

if (!process.env.MONGODB_URI && fs.existsSync(serverEnvPath) && fs.existsSync(dotenvModulePath)) {
  const { parse } = require(dotenvModulePath);
  const serverEnv = parse(fs.readFileSync(serverEnvPath));
  if (serverEnv.MONGODB_URI) process.env.MONGODB_URI = serverEnv.MONGODB_URI;
}

const port = process.env.AI_ENGINE_PORT || '8000';
const child = spawn(python, ['-m', 'uvicorn', 'app.main:app', '--reload', '--reload-dir', 'app', '--port', port], { cwd: aiDir, stdio: 'inherit' });

for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
