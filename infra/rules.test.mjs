import { after, before, test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, collectionGroup, getDocs, addDoc, serverTimestamp } from 'firebase/firestore';
import { MARKERS } from './audit-markers.mjs';
let env;
// Every record that must read nothing. null means no access record at all.
const UNAPPROVED = {
  missing: null,
  pending: { state: 'pending' },
  denied: { state: 'denied' },
  nostate: { email: 'nostate@test.invalid' },
  capital: { state: 'Approved' },
  revoked: { state: 'revoked' },
  numeric: { state: 1 },
  listed: { state: ['approved'] },
};
before(async () => {
  // firebase emulators:exec sets FIRESTORE_EMULATOR_HOST; the fallback is the port in firebase.json.
  const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8085').split(':');
  env = await initializeTestEnvironment({ projectId: 'demo-casestudy-tech', firestore: { host, port: Number(port), rules: await readFile(new URL('./firestore.rules', import.meta.url), 'utf8') } });
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'students/a/scores/one'), { overall: 4 });
    await setDoc(doc(context.firestore(), 'students/b/scores/one'), { overall: 2 });
    await setDoc(doc(context.firestore(), 'students/deleting/scores/one'), { overall: 3 });
    await setDoc(doc(context.firestore(), 'account_deletions/deleting'), { state: 'pending' });
    // Synthetic access records (POLICY ACC-9). a and b are approved.
    const db = context.firestore();
    for (const uid of ['a', 'b', 'deleting']) {
      await setDoc(doc(db, `access/${uid}`), { state: 'approved', display_name: 'Synthetic', email: `${uid}@test.invalid`, version: 2 });
    }
    for (const [uid, record] of Object.entries(UNAPPROVED)) {
      await setDoc(doc(db, `students/${uid}/scores/one`), { overall: 3 });
      if (record) await setDoc(doc(db, `access/${uid}`), record);
    }
  });
});
after(async () => { await env?.cleanup(); });
const student = (uid, provider = 'google.com') => env.authenticatedContext(uid, { firebase: { sign_in_provider: provider } }).firestore();
test('Google student can read only their own scores', async () => {
  await assertSucceeds(getDoc(doc(student('a'), 'students/a/scores/one')));
  await assertSucceeds(getDocs(collection(student('a'), 'students/a/scores')));
  await assertFails(getDoc(doc(student('a'), 'students/b/scores/one')));
  await assertFails(getDocs(collection(student('a'), 'students/b/scores')));
});
test('unauthenticated and non-Google identities cannot read scores', async () => {
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'students/a/scores/one')));
  await assertFails(getDoc(doc(student('a', 'password'), 'students/a/scores/one')));
});
test('clients cannot create grades or alter deletion markers', async () => {
  await assertFails(setDoc(doc(student('a'), 'students/a/scores/fabricated'), { overall: 5 }));
  await assertFails(setDoc(doc(student('a'), 'account_deletions/a'), { state: 'completed' }));
});
test('queued deletion denies direct reads even with an old valid token', async () => {
  await assertFails(getDoc(doc(student('deleting'), 'students/deleting/scores/one')));
  await assertFails(getDoc(doc(student('deleting'), 'account_deletions/deleting')));
});

test('an unapproved owner cannot read their own scores (AC5)', async () => {
  for (const uid of Object.keys(UNAPPROVED)) {
    await assertFails(getDoc(doc(student(uid), `students/${uid}/scores/one`)));
    await assertFails(getDocs(collection(student(uid), `students/${uid}/scores`)));
  }
});
test('an approved owner can read and another user cannot read either (AC5)', async () => {
  await assertSucceeds(getDoc(doc(student('a'), 'students/a/scores/one')));
  await assertFails(getDoc(doc(student('b'), 'students/a/scores/one')));
  await assertFails(getDoc(doc(student('b'), 'students/pending/scores/one')));
  await assertFails(getDoc(doc(student('pending'), 'students/a/scores/one')));
});
test('approval does not outrank a queued deletion', async () => {
  // 'deleting' has an approved record and a deletion marker.
  await assertFails(getDoc(doc(student('deleting'), 'students/deleting/scores/one')));
});
test('no client can read the access record, its own included (AC5)', async () => {
  const unauthenticated = env.unauthenticatedContext().firestore();
  for (const db of [student('a'), student('pending'), student('b'), unauthenticated]) {
    await assertFails(getDoc(doc(db, 'access/a')));
    await assertFails(getDoc(doc(db, 'access/pending')));
    await assertFails(getDocs(collection(db, 'access')));
  }
});
test('no client can write the access record (AC5)', async () => {
  for (const [db, uid] of [[student('missing'), 'missing'], [student('pending'), 'pending'], [student('denied'), 'denied'], [student('a'), 'a'], [student('b'), 'a']]) {
    await assertFails(setDoc(doc(db, `access/${uid}`), { state: 'approved' }));
    await assertFails(setDoc(doc(db, `access/${uid}`), { state: 'approved' }, { merge: true }));
    await assertFails(deleteDoc(doc(db, `access/${uid}`)));
  }
  await assertFails(updateDoc(doc(student('pending'), 'access/pending'), { state: 'approved' }));
  await assertFails(setDoc(doc(env.unauthenticatedContext().firestore(), 'access/x'), { state: 'approved' }));
  await env.withSecurityRulesDisabled(async (context) => {
    const record = await getDoc(doc(context.firestore(), 'access/pending'));
    if (record.data().state !== 'pending') throw new Error('a client write changed the record');
    if ((await getDoc(doc(context.firestore(), 'access/missing'))).exists()) throw new Error('a client created a record');
  });
});

// Session-data audit (#39, T5): no client can persist free text anywhere, own paths included. The
// app has no Firestore client SDK, so this guards a future one: the catch-all deny must hold.
const FREE_TEXT_PATHS = [
  'students/a',
  'students/a/transcripts/x',
  'students/a/sessions/x',
  'students/a/notes/x',
  'students/a/scores/fabricated',
  'sessions/x',
  'transcripts/x',
  'drafts/a',
  'audit/x',
];
const FREE_TEXT_COLLECTIONS = ['students/a/transcripts', 'students/a/sessions', 'sessions', 'transcripts'];
test('no client can write free text to any path: approved, unapproved or signed out (#39)', async () => {
  const writers = { approved: student('a'), unapproved: student('pending'), signedOut: env.unauthenticatedContext().firestore() };
  for (const db of Object.values(writers)) {
    for (const path of FREE_TEXT_PATHS) {
      await assertFails(setDoc(doc(db, path), { text: MARKERS.clientWrite }));
      await assertFails(setDoc(doc(db, path), { text: MARKERS.clientWrite }, { merge: true }));
    }
    for (const path of FREE_TEXT_COLLECTIONS) await assertFails(addDoc(collection(db, path), { text: MARKERS.clientWrite }));
    // An existing document the approved owner may read still takes no text.
    await assertFails(updateDoc(doc(db, 'students/a/scores/one'), { text: MARKERS.clientUpdate }));
  }
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    for (const path of FREE_TEXT_PATHS) {
      const snapshot = await getDoc(doc(db, path));
      if (JSON.stringify(snapshot.data() ?? {}).includes('CST-AUDIT-')) throw new Error(`a client wrote free text to ${path}`);
    }
    for (const path of FREE_TEXT_COLLECTIONS) {
      const listed = await getDocs(collection(db, path));
      if (listed.docs.some((d) => JSON.stringify(d.data()).includes('CST-AUDIT-'))) throw new Error(`a client added free text to ${path}`);
    }
    if (JSON.stringify((await getDoc(doc(db, 'students/a/scores/one'))).data()).includes('CST-AUDIT-')) throw new Error('a client changed a score');
  });
});

// #40: a score record as the grading service writes it (report contract v1 §7). Synthetic.
const record = (scenario, extra = {}) => ({
  scenario_id: scenario,
  completed_at: new Date('2026-12-01T09:00:00Z'),
  overall: { value: 4, display: '4.0' },
  categories: ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ id: `category_${id}`, level: 4 })),
  provenance: null,
  ...extra,
});
test('#40 records: the owner reads their own, never another student\'s (AC3)', async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'students/a/scores/session-a'), record('crisis_risk', { safety_result: 'met' }));
    await setDoc(doc(context.firestore(), 'students/b/scores/session-b'), record('routine_intake'));
  });
  const own = await assertSucceeds(getDoc(doc(student('a'), 'students/a/scores/session-a')));
  if (own.data().safety_result !== 'met') throw new Error('the owner could not read the crisis record');
  await assertFails(getDoc(doc(student('a'), 'students/b/scores/session-b')));
  await assertFails(getDocs(collection(student('a'), 'students/b/scores')));
  // A collection-group query would span every student's records.
  await assertFails(getDocs(collectionGroup(student('a'), 'scores')));
});
test('#40 records: no client creates, changes or deletes one, even its owner (AC1, AC3)', async () => {
  const db = student('a');
  await assertFails(setDoc(doc(db, 'students/a/scores/forged'), record('routine_intake')));
  // A client-supplied completion time is rejected along with the rest (REP-5).
  await assertFails(setDoc(doc(db, 'students/a/scores/timed'), record('routine_intake', { completed_at: serverTimestamp() })));
  await assertFails(updateDoc(doc(db, 'students/a/scores/session-a'), { 'overall.value': 5 }));
  await assertFails(deleteDoc(doc(db, 'students/a/scores/session-a')));
  await assertFails(setDoc(doc(student('b'), 'students/a/scores/planted'), record('routine_intake')));
});
