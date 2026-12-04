// Canary markers and the allowed-store list for the session-data audit (#39, R1, R5).
//
// Each marker is a synthetic string standing in for something a student typed. A scan looks for
// MARKER_PREFIX, so any marker found anywhere is caught.
//
// ALLOWED_SESSION_CONTENT_STORES names every persistent store that may hold session content. It
// is empty. The binding rule is SDD v1.0 RC-03 and ARCHITECTURE section 8: session content exists
// only in app memory and transient processing. POLICY DAT-1 restates it with one exception in force,
// the report PDF the student chooses to export to their own device (REP-1). Its other exception, the
// saved transcript (docs/decisions/transcript-storage.md), is not in effect until the owner's SDD
// change note.
//
// A retention change that adds a store must name it here and in every list that gates the store:
// STORAGE_ALLOWED in apps/student/tests/data-audit-guards.test.ts for a device store; FIRESTORE_IMPORT_ALLOW_LIST
// and WRITING_SERVICES in services/*/tests/test_no_session_content_writes.py for a service writer;
// KNOWN_STORES in data-audit.test.mjs for a cloud resource; and the
// ALLOWED_SESSION_CONTENT_STORES copies in services/*/tests/audit_markers.py and
// apps/student/tests/support/auditMarkers.ts. The marker scans look for plaintext, so an encrypted store would pass
// them with content in it: those per-store lists, which fail on any new store whatever it holds,
// are the real gate. This list only records the decision.
export const MARKER_PREFIX = 'CST-AUDIT-';

export const MARKERS = Object.freeze({
  clientWrite: 'CST-AUDIT-client-free-text-5b2e',
  clientUpdate: 'CST-AUDIT-client-update-c81d',
});

export const ALLOWED_SESSION_CONTENT_STORES = Object.freeze([]);
