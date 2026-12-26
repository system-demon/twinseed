/**
 * HTTP / JSON-RPC assertions against a local Twinseed server.
 * Picks a free port and talks to 127.0.0.1. Does not fetch /diagram SVG.
 *
 *   node scripts/http-surface.js
 */

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOST = '127.0.0.1';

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

async function rpc(method, params = {}, { sessionId, id = 1 } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (sessionId) headers['x-session-id'] = sessionId;
  const res = await fetch(`${origin}/rpc`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
  });
  assert.equal(res.ok, true, `POST /rpc ${method} HTTP ${res.status}`);
  return res.json();
}

function rpcResult(body, method) {
  assert.equal(body.error, undefined, `${method} error: ${JSON.stringify(body.error)}`);
  assert.ok(body.result, `${method} missing result`);
  return body.result;
}

const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'twinseed-http-outside-'));
const outsideFile = path.join(outsideDir, 'secret.yml');
const MARKER = 'twinseed-http-include-escape-marker';
fs.writeFileSync(outsideFile, `p: ${MARKER}\n`);

try {
  await waitForHealth(`${origin}/health`);

  const health = await (await fetch(`${origin}/health`)).json();
  assert.equal(health.ok, true);
  assert.equal(health.service, 'twinseed');
  assert.equal(health.port, port);

  const ping = rpcResult(await rpc('ping'), 'ping');
  assert.equal(ping.ok, true);
  assert.equal(typeof ping.pong, 'number');

  const templates = rpcResult(await rpc('listTemplates'), 'listTemplates');
  assert.ok(templates.templates.includes('concept'));
  assert.ok(templates.templates.includes('demo'));
  assert.ok(templates.templates.includes('product'));

  const conceptData = {
    id: 'json-rpc',
    name: 'JSON-RPC',
    description: 'RPC over JSON',
    version: '2.0',
    status: 'stable',
  };

  const component = rpcResult(
    await rpc('renderComponent', { componentId: 'concept', data: conceptData }, { sessionId: 'rpc-render' }),
    'renderComponent',
  );
  assert.match(component.html, /<div class="definedterm" id="json-rpc">/);
  assert.match(component.html, /<h1 class="name">JSON-RPC<\/h1>/);
  assert.equal(component.ldJson['@type'], 'DefinedTerm');
  assert.equal(component.ldJson.name, 'JSON-RPC');
  assert.equal(component.ldJson.version, '2.0');
  assert.equal(component.contentMap['#json-rpc .status'], 'stable');

  const document = rpcResult(
    await rpc('renderDocument', { componentId: 'concept', data: conceptData }, { sessionId: 'rpc-render' }),
    'renderDocument',
  );
  assert.match(document.document, /<!DOCTYPE html>/);
  assert.match(document.document, /<script type="application\/ld\+json">/);
  assert.match(document.document, /"@type": "DefinedTerm"/);
  assert.match(document.document, /JSON-RPC/);

  const inline = rpcResult(
    await rpc('renderInline', { yaml: 'h1: Hello Twinseed\n' }),
    'renderInline',
  );
  assert.equal(inline.html, '<h1>Hello Twinseed</h1>');

  const feedRpc = rpcResult(
    await rpc('renderFeed', { path: 'examples/17-feed/knowledge.map.yml', format: 'atom' }),
    'renderFeed',
  );
  assert.equal(feedRpc.format, 'atom');
  assert.equal(feedRpc.channel.title, 'Twinseed Linked-Data Notes');
  assert.deepEqual(
    feedRpc.items.map((item) => item.title),
    ['RDF graph', 'JSON-LD', 'Feed leaf — Atom / RSS from the same seed'],
  );
  assert.match(feedRpc.xml, /<feed xmlns="http:\/\/www\.w3\.org\/2005\/Atom">/);
  assert.match(feedRpc.xml, /twinseed:local#rdf-graph/);

  const contextRpc = rpcResult(
    await rpc('renderContext', { path: 'examples/17-feed/knowledge.map.yml' }),
    'renderContext',
  );
  assert.equal(contextRpc.format, 'twinseed.context.v1');
  assert.equal(contextRpc.title, 'Twinseed Linked-Data Notes');
  assert.deepEqual(
    contextRpc.entities.map((e) => e.id),
    ['#rdf-graph', '#json-ld', '#changelog'],
  );
  assert.match(contextRpc.prompt, /Twinseed Linked-Data Notes/);

  const backlinks = rpcResult(
    await rpc('getBacklinks', { path: 'examples/17-feed/knowledge.map.yml', id: 'json-ld' }),
    'getBacklinks',
  );
  assert.equal(backlinks.backlinks.id, 'json-ld');
  assert.deepEqual(backlinks.backlinks.related.slice().sort(), ['changelog', 'rdf-graph']);

  const sessionId = 'rpc-state';
  const updated = rpcResult(
    await rpc(
      'updateState',
      {
        componentId: 'concept',
        itemId: 'json-rpc',
        data: conceptData,
        updates: { version: '2.1' },
      },
      { sessionId },
    ),
    'updateState',
  );
  assert.match(updated.newHtml, /<dd class="version">2\.1<\/dd>/);
  assert.equal(updated.newLdJson.version, '2.1');
  assert.equal(updated.state.version, '2.1');

  const stored = rpcResult(
    await rpc('getState', { itemId: 'json-rpc' }, { sessionId }),
    'getState',
  );
  assert.equal(stored.state.version, '2.1');
  assert.equal(stored.state.name, 'JSON-RPC');

  const escaped = await rpc('renderInline', {
    yaml: `include: ${JSON.stringify(outsideFile)}\n`,
    baseDir: 'examples',
  });
  assert.ok(escaped.error, 'include outside the repository was accepted');
  const escapeText = JSON.stringify(escaped);
  assert.equal(escapeText.includes(MARKER), false, 'outside include leaked file contents');
  assert.match(escaped.error.message, /outside the repository/i);

  const watchSession = 'rpc-watch';
  rpcResult(
    await rpc(
      'addWatch',
      {
        id: 'version-bump',
        mode: 'change',
        ref: '#json-rpc .version',
        conceptId: 'json-rpc',
        message: 'JSON-RPC concept version changed — review dependents.',
      },
      { sessionId: watchSession },
    ),
    'addWatch change',
  );
  rpcResult(
    await rpc(
      'addWatch',
      {
        id: 'deprecated',
        mode: 'when',
        ref: '#json-rpc .status',
        operator: '==',
        value: 'deprecated',
        conceptId: 'json-rpc',
        message: 'Warning: JSON-RPC concept marked deprecated.',
      },
      { sessionId: watchSession },
    ),
    'addWatch when',
  );

  const watchBase = {
    componentId: 'concept',
    itemId: 'json-rpc',
    data: {
      id: 'json-rpc',
      name: 'JSON-RPC 2.0',
      description: 'A lightweight remote procedure call protocol encoded in JSON.',
      version: '2.0',
      status: 'stable',
    },
  };

  const primed = rpcResult(
    await rpc('updateState', { ...watchBase, updates: {} }, { sessionId: watchSession }),
    'updateState prime',
  );
  assert.deepEqual(primed.alerts ?? [], []);

  const bumped = rpcResult(
    await rpc(
      'updateState',
      { ...watchBase, updates: { version: '2.1' } },
      { sessionId: watchSession },
    ),
    'updateState version bump',
  );
  const versionAlert = (bumped.alerts ?? []).find((a) => a.watchId === 'version-bump');
  assert.ok(versionAlert, 'expected version-bump change alert');
  assert.equal(versionAlert.mode, 'change');
  assert.equal(versionAlert.previousValue, '2.0');
  assert.equal(versionAlert.currentValue, '2.1');

  const unchanged = rpcResult(
    await rpc(
      'updateState',
      { ...watchBase, updates: { version: '2.1' } },
      { sessionId: watchSession },
    ),
    'updateState unchanged version',
  );
  assert.equal(
    (unchanged.alerts ?? []).some((a) => a.watchId === 'version-bump'),
    false,
    'change watch fired without a value change',
  );

  const deprecated = rpcResult(
    await rpc(
      'updateState',
      { ...watchBase, updates: { version: '2.1', status: 'deprecated' } },
      { sessionId: watchSession },
    ),
    'updateState deprecated',
  );
  const depAlert = (deprecated.alerts ?? []).find((a) => a.watchId === 'deprecated');
  assert.ok(depAlert, 'expected deprecated edge alert');
  assert.equal(depAlert.mode, 'when');
  assert.equal(depAlert.currentValue, 'deprecated');
  assert.equal(deprecated.newLdJson.creativeWorkStatus, 'Deprecated');

  const stillDeprecated = rpcResult(
    await rpc(
      'updateState',
      { ...watchBase, updates: { version: '2.1', status: 'deprecated' } },
      { sessionId: watchSession },
    ),
    'updateState still deprecated',
  );
  assert.equal(
    (stillDeprecated.alerts ?? []).some((a) => a.watchId === 'deprecated'),
    false,
    'when watch re-fired while the condition stayed true',
  );

  const listed = rpcResult(await rpc('listWatches', {}, { sessionId: watchSession }), 'listWatches');
  assert.deepEqual(
    listed.watches.map((w) => w.id).sort(),
    ['deprecated', 'version-bump'],
  );

  const feedRes = await fetch(`${origin}/feed?path=examples/17-feed/knowledge.map.yml`);
  assert.equal(feedRes.status, 200);
  assert.match(feedRes.headers.get('content-type') ?? '', /atom\+xml/);
  const feedXml = await feedRes.text();
  assert.match(feedXml, /<title>Twinseed Linked-Data Notes<\/title>/);
  assert.match(feedXml, /<title>RDF graph<\/title>/);
  assert.match(feedXml, /<title>JSON-LD<\/title>/);
  assert.match(feedXml, /twinseed:local#changelog/);
  assert.match(feedXml, new RegExp(`http://${HOST}:${port}/feed\\?path=examples/17-feed/knowledge\\.map\\.yml`));

  const rssRes = await fetch(`${origin}/feed?path=examples/17-feed/knowledge.map.yml&format=rss`);
  assert.equal(rssRes.status, 200);
  assert.match(rssRes.headers.get('content-type') ?? '', /rss\+xml/);
  const rssXml = await rssRes.text();
  assert.match(rssXml, /<rss version="2.0">/);
  assert.match(rssXml, /<guid isPermaLink="false">twinseed:local#json-ld<\/guid>/);

  const feedMissing = await fetch(`${origin}/feed`);
  assert.equal(feedMissing.status, 400);
  const feedMissingBody = await feedMissing.json();
  assert.match(feedMissingBody.error, /path must be a non-empty string/);

  const feedEscape = await fetch(`${origin}/feed?path=../../etc/passwd`);
  assert.equal(feedEscape.status, 400);
  const feedEscapeBody = await feedEscape.json();
  assert.match(feedEscapeBody.error, /inside the repository/);

  const contextRes = await fetch(`${origin}/context?path=examples/17-feed/knowledge.map.yml`);
  assert.equal(contextRes.status, 200);
  const contextPack = await contextRes.json();
  assert.equal(contextPack.format, 'twinseed.context.v1');
  assert.equal(contextPack.title, 'Twinseed Linked-Data Notes');
  assert.equal(contextPack.entities.length, 3);
  assert.equal(contextPack.entities[1].name, 'JSON-LD');
  assert.match(contextPack.prompt, /### JSON-LD \(DefinedTerm\)/);

  const promptRes = await fetch(
    `${origin}/context?path=examples/17-feed/knowledge.map.yml&promptOnly=1`,
  );
  assert.equal(promptRes.status, 200);
  assert.match(promptRes.headers.get('content-type') ?? '', /markdown/);
  const prompt = await promptRes.text();
  assert.match(prompt, /^# Twinseed Linked-Data Notes/m);
  assert.match(prompt, /Prefer these entities and relations/);

  const contextMissing = await fetch(`${origin}/context`);
  assert.equal(contextMissing.status, 400);

  console.log('ok   http surface assertions');
} catch (err) {
  console.error(`http-surface: ${err.message}`);
  if (serverLog) console.error(serverLog.slice(-800));
  stopServer();
  fs.rmSync(outsideDir, { recursive: true, force: true });
  process.exit(1);
} finally {
  stopServer();
  fs.rmSync(outsideDir, { recursive: true, force: true });
}
