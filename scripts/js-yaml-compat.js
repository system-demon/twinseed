/**
 * Assert js-yaml 5 seed shapes whose meaning Twinseed preserved or changed.
 *
 *   node scripts/js-yaml-compat.js
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { load } from '../src/parser/yaml.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(root, 'src', 'cli.js');
const fixtures = path.join(root, 'scripts', 'fixtures');

function cliJson(file) {
  const stdout = execFileSync(process.execPath, [cli, file, '--json'], {
    cwd: root,
    encoding: 'utf8',
  });
  return JSON.parse(stdout);
}

function cliFail(file) {
  try {
    execFileSync(process.execPath, [cli, file, '--json'], {
      cwd: root,
      encoding: 'utf8',
      stdio: 'pipe',
    });
  } catch (err) {
    return String(err.stderr ?? err.message ?? '');
  }
  throw new Error(`${file} was expected to fail`);
}

const dated = cliJson(path.join(fixtures, 'unquoted-date.yml'));
assert.equal(
  dated.ldJson.datePublished,
  '2026-08-05',
  'unquoted date should render as the text written in the seed',
);
assert.equal(dated.html, '<div id="changelog" class="techarticle"><p>hi</p></div>');

const merged = cliJson(path.join(fixtures, 'merge-keys.yml'));
assert.equal(merged.html, '<base>\n<copy><p>yo</p></copy>');
assert.equal(merged.html.includes('<<'), false, 'merge key leaked into HTML');

const binary = load(fs.readFileSync(path.join(fixtures, 'binary-tag.yml'), 'utf8'));
assert.equal(binary.p, 'hi');
assert.ok(binary.bin, '!!binary value missing');
assert.equal(binary.bin.length, 1);
assert.equal(binary.bin[0], 102);

const emptyPath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'twinseed-empty-')), 'empty.yml');
fs.writeFileSync(emptyPath, '');
const emptyErr = cliFail(emptyPath);
assert.match(emptyErr, /seed root must be a mapping/);
fs.rmSync(path.dirname(emptyPath), { recursive: true, force: true });

console.log('ok   js-yaml compat assertions');
