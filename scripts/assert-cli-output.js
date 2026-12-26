/**
 * Assert CLI renders print the expected HTML, JSON-LD, feed, and pack content.
 * Complements the exit-code smokes in scripts/regression.js.
 *
 *   node scripts/assert-cli-output.js
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(root, 'src', 'cli.js');

function cliOut(args) {
  return execFileSync(process.execPath, [cli, ...args], {
    cwd: root,
    encoding: 'utf8',
  });
}

function cliJson(args) {
  return JSON.parse(cliOut([...args, '--json']));
}

function graphNodes(ldJson) {
  if (Array.isArray(ldJson?.['@graph'])) return ldJson['@graph'];
  return ldJson ? [ldJson] : [];
}

function ldPayload(html) {
  const open = '<script type="application/ld+json">';
  const start = html.indexOf(open);
  assert.notEqual(start, -1, 'document is missing the JSON-LD script tag');
  const from = start + open.length;
  const end = html.indexOf('</script>', from);
  assert.notEqual(end, -1, 'JSON-LD script tag is not closed');
  return html.slice(from, end);
}

const conceptArgs = [
  'templates/concept.yml',
  'id=json-rpc',
  'name=JSON-RPC',
  'description=RPC over JSON',
  'version=2.0',
  'status=stable',
];

const concept = cliJson(conceptArgs);
assert.match(concept.html, /<div class="definedterm" id="json-rpc">/);
assert.match(concept.html, /<h1 class="name">JSON-RPC<\/h1>/);
assert.match(concept.html, /<p class="description">RPC over JSON<\/p>/);
assert.match(concept.html, /<dd class="version">2\.0<\/dd>/);
assert.match(concept.html, /<dd class="status">stable<\/dd>/);
assert.equal(concept.ldJson['@type'], 'DefinedTerm');
assert.equal(concept.ldJson['@id'], '#json-rpc');
assert.equal(concept.ldJson.name, 'JSON-RPC');
assert.equal(concept.ldJson.description, 'RPC over JSON');
assert.equal(concept.ldJson.termCode, 'json-rpc');
assert.equal(concept.ldJson.version, '2.0');
assert.equal(concept.ldJson.creativeWorkStatus, 'stable');
assert.equal(concept.contentMap['#json-rpc .name'], 'JSON-RPC');
assert.equal(concept.contentMap['#json-rpc .version'], '2.0');

const conceptDoc = cliOut([...conceptArgs, '--doc']);
assert.match(conceptDoc, /<!DOCTYPE html>/);
assert.match(conceptDoc, /<h1 class="name">JSON-RPC<\/h1>/);
const conceptLd = JSON.parse(ldPayload(conceptDoc));
assert.equal(conceptLd['@type'], 'DefinedTerm');
assert.equal(conceptLd.name, 'JSON-RPC');

const mapDoc = cliOut(['examples/14-map/site.map.yml', '--doc']);
assert.match(mapDoc, /<title>Twinseed Docs<\/title>/);
assert.match(mapDoc, /<nav><ul><li><a href="#intro">Introduction<\/a><\/li>/);
assert.match(mapDoc, /<a href="#concepts">Concepts<\/a><ul><li><a href="#glossary">Glossary<\/a>/);
assert.match(mapDoc, /<section id="intro">/);
assert.match(mapDoc, /<section id="concepts">/);
assert.match(mapDoc, /<section id="glossary">/);
assert.match(mapDoc, /Welcome to the <\/span><strong>Twinseed<\/strong>/);
assert.match(mapDoc, /<nav class="verso-related"[^>]*>[\s\S]*href="#concepts">Concepts/);
assert.match(mapDoc, /<nav class="verso-pager"><a rel="next" href="#concepts">Concepts →<\/a><\/nav>/);
assert.match(mapDoc, /<nav class="verso-pager"><a rel="prev" href="#intro">← Introduction<\/a><\/nav>/);
const mapLd = JSON.parse(ldPayload(mapDoc));
assert.equal(mapLd['@type'], 'CollectionPage');
assert.equal(mapLd.name, 'Twinseed Docs');
assert.deepEqual(
  (mapLd.hasPart ?? []).map((p) => p['@id']),
  ['#intro', '#concepts', '#glossary'],
);

const mapResolved = cliOut(['examples/14-map/site.map.yml', '--emit', 'resolved']);
assert.match(mapResolved, /href: '#intro'/);
assert.match(mapResolved, /text: Introduction/);
assert.match(mapResolved, /text: Twinseed/);
assert.equal(mapResolved.includes('{ key: seed-name }'), false);

const atom = cliOut(['examples/17-feed/knowledge.map.yml', '--emit', 'atom']);
assert.match(atom, /<feed xmlns="http:\/\/www\.w3\.org\/2005\/Atom">/);
assert.match(atom, /<title>Twinseed Linked-Data Notes<\/title>/);
assert.match(atom, /<id>twinseed:feed:twinseed-linked-data-notes<\/id>/);
assert.match(atom, /<title>RDF graph<\/title>/);
assert.match(atom, /<id>twinseed:local#rdf-graph<\/id>/);
assert.match(atom, /<title>JSON-LD<\/title>/);
assert.match(atom, /<id>twinseed:local#json-ld<\/id>/);
assert.match(atom, /<title>Feed leaf — Atom \/ RSS from the same seed<\/title>/);
assert.match(atom, /<category term="DefinedTerm"/);
assert.match(atom, /<category term="TechArticle"/);

const rss = cliOut(['examples/17-feed/knowledge.map.yml', '--emit', 'rss']);
assert.match(rss, /<rss version="2.0">/);
assert.match(rss, /<title>Twinseed Linked-Data Notes<\/title>/);
assert.match(rss, /<guid isPermaLink="false">twinseed:local#rdf-graph<\/guid>/);
assert.match(rss, /<guid isPermaLink="false">twinseed:local#json-ld<\/guid>/);
assert.match(rss, /<guid isPermaLink="false">twinseed:local#changelog<\/guid>/);
assert.match(rss, /<category>DefinedTerm<\/category>/);
assert.match(rss, /<category>TechArticle<\/category>/);

const pack = JSON.parse(cliOut(['examples/17-feed/knowledge.map.yml', '--emit', 'context']));
assert.equal(pack.format, 'twinseed.context.v1');
assert.equal(pack.title, 'Twinseed Linked-Data Notes');
assert.deepEqual(
  pack.entities.map((e) => e.id),
  ['#rdf-graph', '#json-ld', '#changelog'],
);
assert.equal(pack.entities[0].type, 'DefinedTerm');
assert.equal(pack.entities[0].name, 'RDF graph');
assert.equal(pack.entities[2].type, 'TechArticle');
assert.deepEqual(pack.relations['json-ld'].slice().sort(), ['changelog', 'rdf-graph']);
assert.match(pack.prompt, /# Twinseed Linked-Data Notes/);
assert.match(pack.prompt, /### RDF graph \(DefinedTerm\)/);
assert.match(pack.prompt, /`rdf-graph` ↔ /);

const keysResolved = cliOut(['examples/12-keys.yml', '--emit', 'resolved']);
assert.equal(/\{ key:/.test(keysResolved), false);
assert.match(keysResolved, /https:\/\/example\.com\/support/);
assert.match(keysResolved, /src: \/logo\.svg/);

const stable = cliJson(['examples/19-versions/api.yml', '--profile', 'version=stable']);
assert.match(stable.html, /id="auth-stable"/);
assert.match(stable.html, /authenticate \(stable\)/);
assert.match(stable.html, /POST \/v1\/auth/);
assert.match(stable.html, /id="list-widgets-stable"/);
assert.equal(stable.html.includes('auth-beta'), false);
assert.equal(stable.html.includes('Beta slice'), false);
assert.equal(stable.html.includes('2.0-beta'), false);
const stableIds = graphNodes(stable.ldJson).map((n) => n['@id']);
assert.deepEqual(stableIds, ['#auth-stable', '#list-widgets-stable']);
assert.equal(graphNodes(stable.ldJson)[0].version, '1.0');
assert.equal(graphNodes(stable.ldJson)[0].creativeWorkStatus, 'stable');

const beta = cliJson(['examples/19-versions/api.yml', '--profile', 'version=beta']);
assert.match(beta.html, /id="auth-beta"/);
assert.match(beta.html, /authenticate \(beta\)/);
assert.match(beta.html, /POST \/v2\/auth\/device/);
assert.match(beta.html, /Beta slice/);
assert.match(beta.html, /flag-beta/);
assert.match(beta.html, /id="stream-widgets-beta"/);
assert.equal(beta.html.includes('auth-stable'), false);
assert.equal(beta.html.includes('POST /v1/auth'), false);
const betaIds = graphNodes(beta.ldJson).map((n) => n['@id']);
assert.deepEqual(betaIds, ['#auth-beta', '#stream-widgets-beta']);
assert.equal(graphNodes(beta.ldJson)[0].version, '2.0-beta');
assert.equal(graphNodes(beta.ldJson)[0].creativeWorkStatus, 'beta');

assert.notEqual(stable.html, beta.html);
assert.notDeepEqual(stable.ldJson, beta.ldJson);

console.log('ok   cli output assertions');
