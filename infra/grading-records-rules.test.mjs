// grading-records client rules (#68, D1). Runs against the Firestore emulator only, like rules.test.mjs.
//
// What this proves: the deny-all file infra/session-grading/main.tf releases to `grading-records`
// refuses every client read, list, create, update and delete, signed in or not. A positive control
// first loads allow-all and shows the same calls succeed, so the denials come from the file.
//
// Why it runs on the emulator's (default) database: the emulator does not let a test load rules for
// a named database. Its rules endpoint is per project, and on 2026-12-11 (emulator v1.22.0) a client
// of `grading-records` got the startup rules from firebase.json, not the rules the test loaded. The
// rules hold one database-agnostic match, so the result carries over. That the release targets
// grading-records is pinned by tests/grading_records.tftest.hcl and checked live (runbook §6).
// It uses its own demo project, so it never replaces rules.test.mjs's rules.
import { after, test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { addDoc, collection, deleteDoc, doc, getDoc, getDocs, setDoc, updateDoc } from 'firebase/firestore';

const PROJECT = 'demo-casestudy-grading-records';
// firebase emulators:exec sets FIRESTORE_EMULATOR_HOST; the fallback is the port in firebase.json.
const [HOST, PORT] = (() => {
  const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8085').split(':');
  return [host, Number(port)];
})();
const RULES = await readFile(new URL('./grading-records.rules', import.meta.url), 'utf8');
const ALLOW_ALL = "rules_version = '2';\nservice cloud.firestore { match /databases/{database}/documents { match /{document=**} { allow read, write: if true; } } }";

let env;
const load = async (rules) => {
  await env?.cleanup();
  env = await initializeTestEnvironment({ projectId: PROJECT, firestore: { host: HOST, port: PORT, rules } });
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'claims/session-1'), { created_at: new Date(), expires_at: new Date() });
  });
};
const clients = () => [
  env.authenticatedContext('a', { firebase: { sign_in_provider: 'google.com' } }).firestore(),
  env.unauthenticatedContext().firestore(),
];
// Every client operation on a claim, plus a write elsewhere in the database.
const operations = (db) => [
  () => getDoc(doc(db, 'claims/session-1')),
  () => getDocs(collection(db, 'claims')),
  () => setDoc(doc(db, 'claims/session-2'), { expires_at: new Date() }),
  () => addDoc(collection(db, 'claims'), { expires_at: new Date() }),
  () => updateDoc(doc(db, 'claims/session-1'), { expires_at: new Date() }),
  () => deleteDoc(doc(db, 'claims/session-1')),
  () => setDoc(doc(db, 'anything/else'), { text: 'x' }),
];
after(async () => { await env?.cleanup(); });

test('positive control: the same client calls succeed under allow-all', async () => {
  await load(ALLOW_ALL);
  for (const db of clients()) {
    for (const call of operations(db)) await assertSucceeds(call());
    await env.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'claims/session-1'), { expires_at: new Date() });
    });
  }
});

test('no client can read, list, create, update or delete a grading record', async () => {
  await load(RULES);
  for (const db of clients()) for (const call of operations(db)) await assertFails(call());
});
