// Session-data audit, infrastructure (#39, T9, threat model T4, S5, S6). Static: it reads the
// repository files only and needs no emulator or cloud access.
//
// What the files can prove:
// - The gateway config sets no logging extension, so nothing asks it to log bodies or headers.
// - No Terraform resource adds body logging, Data Access audit logs, a log sink or a log bucket, an
//   Agent Platform endpoint or logging config, or a data store beyond the known ones.
// - Cloud Run keeps each image's command, so the uvicorn --no-access-log flag stands
//   (services/accounts/tests/test_body_logging_off.py pins it in both Dockerfiles).
// - Neither service identity can turn on Agent Platform request-response logging or create a
//   cache or a batch job: their Agent Platform role holds aiplatform.endpoints.predict only, and no
//   identity holds a predefined Agent Platform role. The location is pinned to `us`.
//
// What they can't prove (live checks, docs/decisions/agent-platform-governance.md): that nobody
// turned request-response logging or implicit caching on outside Terraform, that no Data Access
// audit config exists at the folder or organization level, the abuse-monitoring exemption (#115),
// and the platform's own request logs, which record method, URL, status and latency.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALLOWED_SESSION_CONTENT_STORES } from './audit-markers.mjs';

const INFRA = fileURLToPath(new URL('.', import.meta.url));
const GATEWAY = join(INFRA, 'gateway.yaml.template');

const BODY_LOGGING = [
  'log_request',
  'log_response',
  'log_jwt',
  'request_body',
  'response_body',
  'access_log',
  'request_response_logging',
  'predict_request_response_logging',
  'logging_config',
];
// Resources that would log, export or keep request data outside the services' content-free logs.
const FORBIDDEN_RESOURCES = [
  /^google_[a-z_]*iam_audit_config$/, // Data Access audit logs can record request fields.
  /^google_logging_[a-z_]*_sink$/,
  /^google_logging_[a-z_]*bucket_config$/,
  /^google_logging_linked_dataset$/,
  /^google_vertex_ai_/, // Endpoints, caches and logging configs: inference only, through the API.
];
// Every resource type that keeps data. Each instance must be a known store with its reason, or
// named in ALLOWED_SESSION_CONTENT_STORES (empty, R5).
const STORE_TYPES =
  /^google_(storage_bucket|firestore_[a-z_]+|sql_[a-z_]+|bigquery_(dataset|table)|spanner_[a-z_]+|redis_instance|memcache_instance|bigtable_[a-z_]+|alloydb_[a-z_]+|filestore_instance|pubsub_(topic|subscription))$/;
const KNOWN_STORES = {
  'accounts/main.tf google_storage_bucket.build': 'Cloud Build source uploads for the accounts image; deleted after 14 days. No session data.',
  'accounts/main.tf google_firestore_index.access_queue': 'Query index for the admin access queue (#73). Holds no data beyond the access records it indexes.',
  'session-grading/main.tf google_firestore_database.grading_records':
    'Once-per-session grading claims (#68, owner D1/D2, POLICY DAT-2): claims/{session_id} with created_at and expires_at only. No uid, no turn text.',
  'session-grading/main.tf google_firestore_field.grading_record_ttl': 'The TTL policy that deletes those claims after expires_at (#68). Holds no data.',
};
const AGENT_PLATFORM_WRITE_PERMISSIONS = /aiplatform\.(endpoints\.setPublisherModelConfig|cachedContents\.create|batchPredictionJobs\.create)/;

function terraformFiles(dir = INFRA) {
  return readdirSync(dir).flatMap((name) => {
    if (name === '.terraform' || name === 'node_modules') return [];
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return terraformFiles(path);
    return name.endsWith('.tf') ? [path] : [];
  });
}

// The repository's Terraform uses `#` comments only; `//` would cut the URLs in its strings.
const uncommented = (text) => text.split('\n').map((line) => line.replace(/#.*$/, '')).join('\n');
const name = (path) => relative(INFRA, path).split('\\').join('/');
const terraform = () => terraformFiles().map((path) => [name(path), uncommented(readFileSync(path, 'utf8'))]);

// The body of the block that opens at `start` (the index of its `{`).
function block(text, start) {
  let depth = 0;
  for (let index = start; index < text.length; index += 1) {
    if (text[index] === '{') depth += 1;
    if (text[index] === '}') depth -= 1;
    if (depth === 0) return text.slice(start, index + 1);
  }
  throw new Error('unbalanced braces in Terraform');
}

function resources(text) {
  return [...text.matchAll(/resource\s+"([a-z0-9_]+)"\s+"([A-Za-z0-9_-]+)"\s*\{/g)].map((match) => ({
    type: match[1],
    id: match[2],
    body: block(text, match.index + match[0].length - 1),
  }));
}

test('the scan reads the gateway config and every Terraform module', () => {
  const files = terraform().map(([path]) => path);
  for (const module of ['accounts/main.tf', 'session-grading/main.tf', 'ci-deploy/main.tf']) assert.ok(files.includes(module), module);
  assert.match(readFileSync(GATEWAY, 'utf8'), /x-google-backend:/);
});

test('the gateway config sets no logging extension or body logging', () => {
  const text = readFileSync(GATEWAY, 'utf8');
  const keys = [...text.matchAll(/^\s*-?\s*([\w-]+):/gm)].map((match) => match[1]);
  assert.ok(keys.length > 20, 'the template no longer parses as key: value lines');
  assert.deepEqual(keys.filter((key) => /log/i.test(key)), []);
  assert.deepEqual(BODY_LOGGING.filter((token) => text.toLowerCase().includes(token)), []);
});

test('no Terraform sets body logging, audit logs, a log sink or an Agent Platform logging config', () => {
  const found = [];
  for (const [path, text] of terraform()) {
    for (const token of BODY_LOGGING) if (text.toLowerCase().includes(token)) found.push(`${path}: ${token}`);
    for (const { type, id } of resources(text))
      if (FORBIDDEN_RESOURCES.some((pattern) => pattern.test(type))) found.push(`${path}: ${type}.${id}`);
    if (/\bdata_access\b|DATA_READ|DATA_WRITE/.test(text)) found.push(`${path}: Data Access log type`);
  }
  assert.deepEqual(found, []);
});

test('every data store in Terraform is known and holds no session content', () => {
  const stores = terraform().flatMap(([path, text]) =>
    resources(text)
      .filter(({ type }) => STORE_TYPES.test(type))
      .map(({ type, id }) => `${path} ${type}.${id}`),
  );
  assert.deepEqual(ALLOWED_SESSION_CONTENT_STORES, []);
  assert.deepEqual(stores.filter((store) => !(store in KNOWN_STORES) && !ALLOWED_SESSION_CONTENT_STORES.includes(store)), []);
  // A known store that no longer exists is dropped from the list, so the list stays true.
  assert.deepEqual(Object.keys(KNOWN_STORES).filter((store) => !stores.includes(store)), []);
});

test('Cloud Run keeps each image command, so its access log stays off', () => {
  const services = terraform().flatMap(([path, text]) =>
    resources(text)
      .filter(({ type }) => type === 'google_cloud_run_v2_service')
      .map(({ id, body }) => [`${path}:${id}`, body]),
  );
  assert.deepEqual(services.map(([id]) => id).sort(), ['accounts/main.tf:accounts', 'session-grading/main.tf:grading', 'session-grading/main.tf:session']);
  for (const [id, body] of services) {
    assert.doesNotMatch(body, /^\s*(command|args)\s*=/m, id);
    const envNames = [...body.matchAll(/^\s*name\s*=\s*"([^"]+)"/gm)].map((match) => match[1]);
    assert.deepEqual(envNames.filter((env) => /LOG|DEBUG|TRACE|OTEL/.test(env)), [], id);
  }
});

test('no identity can turn on Agent Platform logging or keep content in a cache or batch job', () => {
  const found = [];
  for (const [path, text] of terraform()) {
    if (AGENT_PLATFORM_WRITE_PERMISSIONS.test(text)) found.push(`${path}: Agent Platform write permission`);
    if (/"roles\/aiplatform\.[^"]*"/.test(text)) found.push(`${path}: predefined Agent Platform role`);
    if (/"roles\/(owner|editor)"/.test(text)) found.push(`${path}: primitive role`);
  }
  assert.deepEqual(found, []);
  const main = terraform().find(([path]) => path === 'session-grading/main.tf')[1];
  const role = resources(main).find(({ type, id }) => type === 'google_project_iam_custom_role' && id === 'agent_platform_invoke');
  assert.ok(role, 'the Agent Platform role is gone');
  assert.match(role.body, /permissions\s*=\s*\["aiplatform\.endpoints\.predict"\]/);
  assert.match(main, /agent_platform\s*=\s*\{\s*location\s*=\s*"us"/);
});

test('the checks catch what they look for (positive controls)', () => {
  const sample = uncommented(`
    resource "google_project_iam_audit_config" "all" { service = "allServices" }
    resource "google_logging_project_sink" "copy" { name = "x" } # a comment with a { brace
    resource "google_storage_bucket" "transcripts" { name = "x" }
    resource "google_vertex_ai_endpoint" "e" { predict_request_response_logging_config { enabled = true } }
  `);
  const types = resources(sample).map(({ type }) => type);
  assert.deepEqual(types, ['google_project_iam_audit_config', 'google_logging_project_sink', 'google_storage_bucket', 'google_vertex_ai_endpoint']);
  assert.deepEqual(types.filter((type) => FORBIDDEN_RESOURCES.some((pattern) => pattern.test(type))), [
    'google_project_iam_audit_config',
    'google_logging_project_sink',
    'google_vertex_ai_endpoint',
  ]);
  assert.ok(STORE_TYPES.test('google_storage_bucket'));
  assert.ok(BODY_LOGGING.some((token) => sample.includes(token)));
  assert.ok(AGENT_PLATFORM_WRITE_PERMISSIONS.test('"aiplatform.cachedContents.create"'));
});
