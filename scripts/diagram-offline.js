/**
 * Offline diagram assertions: local SVG, no PlantUML network.
 * Usage: node scripts/diagram-offline.js
 */

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderYaml } from '../src/parser/yamlDom.js';
import { jsonDiagramSvg, jsonDiagramText } from '../src/server/diagram.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOST = '127.0.0.1';

const yaml = fs.readFileSync(path.join(root, 'exemplar/templates/diagram-focus.skel.yml'), 'utf8');
const rendered = renderYaml(yaml, { baseDir: path.join(root, 'exemplar/templates') });
const svg = jsonDiagramSvg(rendered.ldJson);
const uml = jsonDiagramText(rendered.ldJson);

assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
assert.match(svg, /data-diagram-type="twinseed-json"/);
assert.match(svg, /Diagram focus/);
assert.match(svg, /practicing/);
assert.match(svg, /#2e5a4a/);
assert.match(svg, /#b3541e/);
assert.doesNotMatch(svg, /"DiagramHighlight"/);
assert.doesNotMatch(svg, /"DiagramFocusSet"/);
assert.match(uml, /@startjson/);
assert.match(uml, /#highlight "@graph" \/ "0" \/ "status" <<Focus>>/);

const escaped = jsonDiagramSvg({ name: '<script>alert(1)</script>' });
assert.match(escaped, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
assert.doesNotMatch(escaped, /<script>alert\(1\)<\/script>/);

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, HOST, () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      server.close((err) => (err ? reject(err) : resolve(port)));
    });
    server.on('error', reject);
  });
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
  throw new Error(`server did not become healthy at ${url}`);
}

const port = await freePort();
const origin = `http://${HOST}:${port}`;
const child = spawn(process.execPath, [path.join(root, 'src', 'server', 'index.js')], {
  cwd: root,
  env: { ...process.env, PORT: String(port), HOST },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let serverLog = '';
child.stdout.on('data', (chunk) => {
  serverLog += chunk;
});
child.stderr.on('data', (chunk) => {
  serverLog += chunk;
});

function stopServer() {
  if (!child.killed) child.kill('SIGTERM');
}

try {
  await waitForHealth(`${origin}/health`);

  const svgRes = await fetch(`${origin}/diagram`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ yaml, baseDir: 'exemplar/templates' }),
  });
  assert.equal(svgRes.status, 200, `POST /diagram HTTP ${svgRes.status}`);
  assert.match(svgRes.headers.get('content-type') ?? '', /image\/svg\+xml/);
  const liveSvg = await svgRes.text();
  assert.match(liveSvg, /<svg /);
  assert.match(liveSvg, /Diagram focus/);
  assert.match(liveSvg, /#2e5a4a/);

  const umlRes = await fetch(`${origin}/diagram?format=uml`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ yaml, baseDir: 'exemplar/templates' }),
  });
  assert.equal(umlRes.status, 200);
  const liveUml = await umlRes.text();
  assert.match(liveUml, /@startjson/);

  console.log('ok   diagram offline assertions');
} catch (err) {
  console.error(`diagram-offline: ${err.message}`);
  if (serverLog) console.error(serverLog.slice(-800));
  stopServer();
  process.exit(1);
} finally {
  stopServer();
}
