/**
 * Assert --doc (and the other JSON-LD / CSS embedding paths) keep seed
 * content inside its HTML blocks. Fails on unfixed main; passes with the
 * yamlDom.js HTML-embedding escapes.
 *
 *   node scripts/doc-html-escape.js
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderYaml, toDocument } from '../src/parser/yamlDom.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(root, 'src', 'cli.js');
const fixtureRel = path.join('scripts', 'fixtures', 'doc-html-escape.yml');
const fixtureAbs = path.join(root, fixtureRel);
const source = fs.readFileSync(fixtureAbs, 'utf8');

const BREAKOUT_NAME = '</script><script>alert(1)</script>';
const BREAKOUT_DESC = '<!--<script>alert(2)</script>-->';
const BREAKOUT_CSS = '</style><script>alert(1)</script>';

function ldPayload(html) {
  const open = '<script type="application/ld+json">';
  const start = html.indexOf(open);
  assert.notEqual(start, -1, 'document is missing the JSON-LD script tag');
  const from = start + open.length;
  const end = html.indexOf('</script>', from);
  assert.notEqual(end, -1, 'JSON-LD script tag is not closed');
  return html.slice(from, end);
}

function stylePayload(html) {
  const open = '<style>';
  const start = html.indexOf(open);
  assert.notEqual(start, -1, 'document is missing the <style> tag');
  const from = start + open.length;
  const end = html.toLowerCase().indexOf('</style>', from);
  assert.notEqual(end, -1, '<style> tag is not closed');
  return html.slice(from, end);
}

function assertDocSafe(html, label) {
  const ld = ldPayload(html);
  assert.equal(
    ld.includes('</script>'),
    false,
    `${label}: JSON-LD payload still contains raw </script>`,
  );
  assert.equal(
    ld.includes('<!--'),
    false,
    `${label}: JSON-LD payload still contains raw <!--`,
  );
  const parsed = JSON.parse(ld);
  assert.equal(parsed.name, BREAKOUT_NAME, `${label}: JSON-LD name did not round-trip`);
  assert.equal(
    parsed.description,
    BREAKOUT_DESC,
    `${label}: JSON-LD description did not round-trip`,
  );

  const css = stylePayload(html);
  assert.equal(
    /<\/style/i.test(css),
    false,
    `${label}: CSS payload still contains raw </style`,
  );
  assert.equal(
    css.includes(BREAKOUT_CSS),
    false,
    `${label}: CSS payload still contains the raw breakout sequence`,
  );
  assert.match(
    css,
    /h1\s*>\s*span/,
    `${label}: CSS > combinator was altered`,
  );
  assert.match(
    html,
    /<\/style>\s*<script type="application\/ld\+json">/,
    `${label}: style block does not close before the JSON-LD script`,
  );
}

const doc = execFileSync(process.execPath, [cli, fixtureRel, '--doc'], {
  cwd: root,
  encoding: 'utf8',
});
assertDocSafe(doc, 'CLI --doc');

const fragment = execFileSync(process.execPath, [cli, fixtureRel], {
  cwd: root,
  encoding: 'utf8',
});
const fragmentLd = ldPayload(fragment);
assert.equal(fragmentLd.includes('</script>'), false, 'CLI ldScript still contains raw </script>');
assert.equal(JSON.parse(fragmentLd).name, BREAKOUT_NAME, 'CLI ldScript name did not round-trip');

const rendered = renderYaml(source, { baseDir: path.dirname(fixtureAbs) });
assertDocSafe(toDocument(rendered), 'toDocument / HTTP format=doc');
assert.equal(
  rendered.ldJson['@graph']?.[0]?.name ?? rendered.ldJson.name,
  BREAKOUT_NAME,
  'ldJson object should keep the original unescaped string',
);

const mapSource = `
"@context": "https://schema.org"
map:
  title: "Escape map"
  ld:
    "@type": CollectionPage
    name: ${JSON.stringify(BREAKOUT_NAME)}
  items:
    - key: intro
      include: "intro.yml"
`;
const mapDir = path.join(root, 'examples', '14-map');
const mapItem = renderYaml(mapSource, { baseDir: mapDir, item: 'intro' });
const mapLd = ldPayload(mapItem.ldScript);
assert.equal(mapLd.includes('</script>'), false, 'map item ldScript still contains raw </script>');
assert.equal(JSON.parse(mapLd).name, BREAKOUT_NAME, 'map item JSON-LD name did not round-trip');

console.log('ok   doc html escape');
