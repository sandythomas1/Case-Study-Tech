// Canary markers and the allowed-store list for the session-data audit (#39, R1, R5).
//
// Each marker is a synthetic string riding one place a student or the persona can put text. A scan
// looks for MARKER_PREFIX, so any marker found anywhere is caught.
//
// ALLOWED_SESSION_CONTENT_STORES names every place on the device that may keep session content. It
// is empty. The binding rule is SDD v1.0 RC-03 and ARCHITECTURE section 8: session content exists
// only in app memory and transient processing. POLICY DAT-1 restates it with one exception in force,
// the report PDF the student chooses to export to their own device (REP-1). Its other exception, the
// saved transcript (docs/decisions/transcript-storage.md), is not in effect until the owner's SDD
// change note, and it is kept by the grading service, not on the device.
//
// A retention change that adds a store must name it here and in every list that gates the store:
// STORAGE_ALLOWED in tests/data-audit-guards.test.ts for a device store; FIRESTORE_IMPORT_ALLOW_LIST
// and WRITING_SERVICES in services/*/tests/test_no_session_content_writes.py for a service writer;
// KNOWN_STORES in infra/data-audit.test.mjs for a cloud resource; and the
// ALLOWED_SESSION_CONTENT_STORES copies in services/*/tests/audit_markers.py and
// infra/audit-markers.mjs. The marker scans look for plaintext, so an encrypted store would pass
// them with content in it: those per-store lists, which fail on any new store whatever it holds,
// are the real gate. This list only records the decision.
export const MARKER_PREFIX = 'CST-AUDIT-';

export const MARKERS = {
  turn: 'CST-AUDIT-client-turn-4b1e',
  reply: 'CST-AUDIT-client-reply-9d27',
  draft: 'CST-AUDIT-client-draft-c3f0',
  lateTurn: 'CST-AUDIT-client-late-turn-2a85',
  state: 'CST-AUDIT-client-state-71aa',
} as const;

export const ALLOWED_SESSION_CONTENT_STORES: readonly string[] = [];

// The stores whose content holds a marker and that the allowed list does not name.
export function leaks(stores: Record<string, unknown>): string[] {
  return Object.entries(stores)
    .filter(([name, content]) => !ALLOWED_SESSION_CONTENT_STORES.includes(name) && serialized(content).includes(MARKER_PREFIX))
    .map(([name]) => name);
}

function serialized(content: unknown): string {
  if (typeof content === 'string') return content;
  try {
    return JSON.stringify(content) ?? '';
  } catch {
    return String(content);
  }
}
