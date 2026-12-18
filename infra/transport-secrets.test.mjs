// Encrypted transport and server-side secrets, infrastructure (#23, RC-06). Static: it reads the
// repository files only and needs no emulator or cloud access.
//
// What the files can prove:
// - The gateway is declared HTTPS-only, and no gateway or Terraform URL is plain HTTP.
// - Every Cloud Run setting with a key-like name is read from Secret Manager and never set inline, so
//   a rotated key needs a new server revision and no client release. Any version is accepted: #104
//   will pin them.
// - The Terraform configuration declares no secret version and never reads a key's value.
//
// What they can't prove: that the live endpoints refuse plain HTTP (`infra/accounts/check_gateway.py`
// checks the development project), or that Terraform state is free of keys. It isn't: it holds the
// identity API key as provider-managed data (infra/accounts/README.md; #104 covers it).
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

const plainHttpUrls = (text) => [...text.matchAll(/\bhttp:\/\/[^\s"']*/gi)].map((match) => match[0]);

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

// Settings with a key-like name, each marked as read from Secret Manager or not.
function secretSettings(text) {
  const named = [...text.matchAll(new RegExp(`\\bname\\s*=\\s*"(${SECRET_NAME})"`, 'g'))].map((match) => {
    const body = enclosingBlock(text, match.index);
    const fromSecret = /secret_key_ref\s*\{[^}]*\bsecret\s*=[^}]*\}/.test(body);
    return { name: match[1], safe: fromSecret && !/\bvalue\s*=/.test(body) };
  });
  // A map entry (`CST_X_KEY = v`, `"CST_X_KEY" = v` or `CST_X_KEY : v`) feeds a plain env value, so
  // it is never safe.
  const mapped = [...text.matchAll(new RegExp(`\\b(${SECRET_NAME})"?\\s*(?:=(?!=)|:)`, 'g'))].map((match) => ({ name: match[1], safe: false }));
  return [...named, ...mapped];
}

// These checks read .tf files, so configuration in Terraform's JSON form would go unseen.
test('no Terraform is written as .tf.json', () => {
  const files = readdirSync(INFRA, { recursive: true }).map(String);
  assert.deepEqual(files.filter((path) => path.endsWith('.tf.json') && !/node_modules|\.terraform[\\/]/.test(path)), []);
});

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

// A declared secret version carries its value, and `.key_string` is a generated API key's value.
const SECRET_VALUE = /google_secret_manager_secret_version|\.key_string\b/;

test('the Terraform configuration declares no secret version and reads no key value', () => {
  for (const [path, text] of terraform()) assert.doesNotMatch(text, SECRET_VALUE, path);
});

test('the checks catch what they look for (positive controls)', () => {
  const inline = 'env {\n name = "CST_X_API_KEY"\n value = var.key\n}';
  const pinned = 'env {\n name = "CST_X_API_KEY"\n value_source { secret_key_ref { secret = "x" version = "3" } }\n}';
  const good = 'env {\n name = "CST_X_API_KEY"\n value_source {\n secret_key_ref {\n secret = "x"\n version = "latest"\n }\n }\n}';
  const both = 'env {\n name = "CST_X_API_KEY"\n value = "x"\n value_source { secret_key_ref { secret = "x" version = "3" } }\n}';
  const safety = (text) => secretSettings(text).map(({ safe }) => safe);
  assert.deepEqual([pinned, good].map(safety), [[true], [true]]);
  assert.deepEqual([inline, both].map(safety), [[false], [false]]);
  for (const entry of ['CST_X_TOKEN = var.t', '"CST_X_TOKEN" = "t"', 'CST_X_TOKEN : var.t', '"CST_X_TOKEN": var.t'])
    assert.deepEqual(safety(`for_each = { ${entry} }`), [false], entry);
  assert.match('output "x" { value = google_apikeys_key.identity.key_string }', SECRET_VALUE);
  assert.deepEqual(plainHttpUrls('a = "http://example.test/x" b = "HTTP://example.test"'), ['http://example.test/x', 'HTTP://example.test']);
});
