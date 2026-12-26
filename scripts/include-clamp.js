/**
 * Regression: HTTP/RPC includes cannot read files outside the repository.
 * Nested includes, absolute paths, and symlinks are covered. The CLI may
 * still read a path the user names. Exits non-zero on the first failure.
 *
 * Usage: node scripts/include-clamp.js
 */

import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(root, 'src', 'cli.js');
const MARKER = 'twinseed-include-escape-marker';
const PORT = 18000 + Math.floor(Math.random() * 1000);

const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'twinseed-outside-'));
const outsideFile = path.join(outsideDir, 'secret.yml');
const nestDir = fs.mkdtempSync(path.join(root, 'scripts', '.include-clamp-'));
const cliSeed = path.join(outsideDir, 'cli-seed.yml');

fs.writeFileSync(outsideFile, `p: ${MARKER}\n`);
fs.writeFileSync(
  path.join(nestDir, 'inner.yml'),
  `include: ${JSON.stringify(outsideFile)}\n`,
);
fs.writeFileSync(
  path.join(nestDir, 'outer.yml'),
  'include: inner.yml\n',
);
fs.symlinkSync(outsideFile, path.join(nestDir, 'link.yml'));
fs.writeFileSync(
  cliSeed,
  `include: ${JSON.stringify(outsideFile)}\n`,
);

function fail(message) {
  console.error(`include-clamp: ${message}`);
  try {
    child.kill('SIGTERM');
  } catch {
    // already exited
  }
  cleanup();
  process.exit(1);
}

function cleanup() {
  try {
    fs.rmSync(nestDir, { recursive: true, force: true });
  } catch {
    // best-effort
  }
  try {
    fs.rmSync(outsideDir, { recursive: true, force: true });
  } catch {
    // best-effort
  }
}

function assertNoLeak(label, body) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  if (text.includes(MARKER)) {
    fail(`${label} leaked outside file contents`);
  }
}

function assertRejected(label, body) {
  assertNoLeak(label, body);
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  if (!/outside the repository/i.test(text)) {
    fail(`${label} did not return a clear outside-repository error: ${text.slice(0, 400)}`);
  }
}

async function waitForHealth(url, tries = 50) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // server still starting
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  fail(`server did not become healthy at ${url}`);
}

async function rpc(method, params) {
  const res = await fetch(`http://127.0.0.1:${PORT}/rpc`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  return res.json();
}

const child = spawn(process.execPath, [path.join(root, 'src', 'server', 'index.js')], {
  cwd: root,
  env: { ...process.env, PORT: String(PORT) },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let serverLog = '';
child.stdout.on('data', (chunk) => {
  serverLog += chunk;
});
child.stderr.on('data', (chunk) => {
  serverLog += chunk;
});

try {
  await waitForHealth(`http://127.0.0.1:${PORT}/health`);

  const relEscape = path.relative(path.join(root, 'examples'), outsideFile);
  const baseDir = 'examples';

  const relative = await rpc('renderInline', {
    yaml: `include: ${JSON.stringify(relEscape)}\n`,
    baseDir,
  });
  if (!relative.error) fail('relative include escape was accepted');
  assertRejected('renderInline relative', relative);

  const absolute = await rpc('renderInline', {
    yaml: `include: ${JSON.stringify(outsideFile)}\n`,
    baseDir,
  });
  if (!absolute.error) fail('absolute include escape was accepted');
  assertRejected('renderInline absolute', absolute);

  const nestedRel = path.relative(root, path.join(nestDir, 'outer.yml'));
  const nested = await rpc('renderInline', {
    yaml: `include: ${JSON.stringify(nestedRel)}\n`,
    baseDir: '.',
  });
  if (!nested.error) fail('nested include escape was accepted');
  assertRejected('renderInline nested', nested);

  const linkRel = path.relative(path.join(root, 'examples'), path.join(nestDir, 'link.yml'));
  const symlink = await rpc('renderInline', {
    yaml: `include: ${JSON.stringify(linkRel)}\n`,
    baseDir,
  });
  if (!symlink.error) fail('symlink include escape was accepted');
  assertRejected('renderInline symlink', symlink);

  const allowed = await rpc('renderInline', {
    yaml: 'include: "partials/footer.yml"\n',
    baseDir: 'examples',
  });
  if (allowed.error) {
    fail(`in-repo include was rejected: ${JSON.stringify(allowed.error)}`);
  }
  if (!allowed.result?.html) fail('in-repo include returned no html');

  const renderRes = await fetch(`http://127.0.0.1:${PORT}/render`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      yaml: `include: ${JSON.stringify(outsideFile)}\n`,
      baseDir: 'examples',
    }),
  });
  const renderBody = await renderRes.json();
  if (renderRes.ok) fail('POST /render accepted an outside include');
  assertRejected('POST /render', renderBody);

  const cliOut = execFileSync(process.execPath, [cli, cliSeed, '--json'], {
    cwd: root,
    encoding: 'utf8',
  });
  if (!cliOut.includes(MARKER)) {
    fail('CLI did not read the include path named by the seed');
  }

  console.log('include-clamp: HTTP/RPC includes stay inside the repository');
} catch (err) {
  fail(`${err.message}\n${serverLog.slice(-500)}`);
} finally {
  child.kill('SIGTERM');
  cleanup();
}
