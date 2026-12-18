// Encrypted transport and server-side secrets, infrastructure (#23, RC-06). Static: it reads the
// repository files only and needs no emulator or cloud access.
//
// What the files can prove:
// - The gateway is declared HTTPS-only, and no gateway or Terraform URL is plain HTTP.
// - Every Cloud Run setting with a key-like name is read from Secret Manager at `latest` and never
//   set inline, so a rotated key needs a new server revision and no client release.
// - Terraform never holds a secret's value.
//
// What they can't prove: that the live endpoints refuse plain HTTP. `infra/accounts/check_gateway.py`
// checks that against the development project.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const INFRA = fileURLToPath(new URL('.', import.meta.url));
const SECRET_SETTINGS = ['CST_DEEPGRAM_API_KEY', 'CST_IDENTITY_API_KEY', 'CST_STATE_SIGNING_KEY'];
const SECRET_NAME = '[A-Z][A-Z0-9_]*(?:KEY|SECRET|TOKEN|PASSWORD|CREDENTIAL)[A-Z0-9_]*';

function terraformFiles(dir = INFRA) {
  return readdirSync(dir).flatMap((name) => {
    if (name === '.terraform' || name === 'node_modules') return [];
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return terraformFiles(path);
    return name.endsWith('.tf') ? [path] : [];
  });
}

const uncommented = (text) => text.split('\n').map((line) => line.replace(/#.*$/, '')).join('\n');
const gateway = () => uncommented(readFileSync(join(INFRA, 'gateway.yaml.template'), 'utf8'));
const terraform = () =>
  terraformFiles().map((path) => [relative(INFRA, path).split('\\').join('/'), uncommented(readFileSync(path, 'utf8'))]);

const plainHttpUrls = (text) => [...text.matchAll(/\bhttp:\/\/[^\s"']*/g)].map((match) => match[0]);

// The innermost `{ ... }` around `index`.
function enclosingBlock(text, index) {
  let depth = 0;
  let start = index;
  for (; start >= 0; start -= 1) {
    if (text[start] === '}') depth += 1;
    if (text[start] === '{' && depth-- === 0) break;
  }
  depth = 0;
  for (let end = start; end < text.length; end += 1) {
    if (text[end] === '{') depth += 1;
    if (text[end] === '}' && --depth === 0) return text.slice(start, end + 1);
  }
  throw new Error('unbalanced braces in Terraform');
}

// Settings with a key-like name, each marked as read from Secret Manager at `latest` or not.
function secretSettings(text) {
  const named = [...text.matchAll(new RegExp(`\\bname\\s*=\\s*"(${SECRET_NAME})"`, 'g'))].map((match) => {
    const body = enclosingBlock(text, match.index);
    const fromSecret = /secret_key_ref\s*\{[^}]*\bversion\s*=\s*"latest"[^}]*\}/.test(body);
    return { name: match[1], safe: fromSecret && !/\bvalue\s*=/.test(body) };
  });
  // `CST_X_KEY = value` in a map feeds a plain env value, so it is never safe.
  const mapped = [...text.matchAll(new RegExp(`\\b(${SECRET_NAME})\\s*=(?!=)`, 'g'))].map((match) => ({ name: match[1], safe: false }));
  return [...named, ...mapped];
}

test('the gateway is declared HTTPS-only', () => {
  assert.deepEqual([...gateway().matchAll(/^\s*schemes:\s*(.+?)\s*$/gm)].map((match) => match[1]), ['[https]']);
});

test('no gateway or Terraform URL is plain HTTP', () => {
  assert.deepEqual(plainHttpUrls(gateway()), []);
  assert.deepEqual(terraform().flatMap(([path, text]) => plainHttpUrls(text).map((url) => `${path}: ${url}`)), []);
});

test('every key-like server setting comes from Secret Manager', () => {
  const settings = terraform().flatMap(([, text]) => secretSettings(text));
  assert.deepEqual([...new Set(settings.map(({ name }) => name))].sort(), SECRET_SETTINGS);
  assert.deepEqual(settings.filter(({ safe }) => !safe).map(({ name }) => name), []);
});

test('Terraform holds no secret value', () => {
  for (const [path, text] of terraform()) assert.doesNotMatch(text, /google_secret_manager_secret_version/, path);
});

test('the checks catch what they look for (positive controls)', () => {
  const inline = 'env {\n name = "CST_X_API_KEY"\n value = var.key\n}';
  const pinned = 'env {\n name = "CST_X_API_KEY"\n value_source { secret_key_ref { secret = "x" version = "3" } }\n}';
  const good = 'env {\n name = "CST_X_API_KEY"\n value_source {\n secret_key_ref {\n secret = "x"\n version = "latest"\n }\n }\n}';
  const mapped = 'for_each = { CST_X_TOKEN = var.token }';
  assert.deepEqual([inline, pinned, good, mapped].map((text) => secretSettings(text).map(({ safe }) => safe)), [[false], [false], [true], [false]]);
  assert.deepEqual(plainHttpUrls('address = "http://example.test/x"'), ['http://example.test/x']);
});
