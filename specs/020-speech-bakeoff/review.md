# Review: 020-speech-bakeoff (#20), PR-A

Reviewers (Phase 5, 2026-12-01): security-reviewer (audit), policy-reviewer. qa-tester evidence is in
`verification.md`. The security-reviewer's role writes no file in audit mode, so the Lead recorded its
findings here.

**Blocking findings: none.** Security verdict: PASS WITH FINDINGS (no CRITICAL or HIGH). Policy: no
blocking finding, one ESCALATE. Both escalations are settled by the owner (below).

## Findings and dispositions

| # | Source | Sev | Finding | Disposition |
|---|---|---|---|---|
| S1 | security | MEDIUM | Cost abuse: there is no per-UID turn ceiling, signed state can be replayed for `check`, and there's no budget or quota caps in Terraform (T5-4/6/7). | **Owner decided 2026-12-01:** "You set caps first (Recommended)". The budget alert, Speech/TTS quota caps and Deepgram balance cap are owner step O1, before `speech_bench_enabled=true`. No per-UID ceiling in code. |
| S2 | security | LOW | The inner deadlines (STT 10 + persona 20 + TTS 10) exceed the gateway's 30 s and the client's 25 s (AD-3). | **Fixed:** one 24 s overall bench-turn deadline returns 504 `speech_timeout`. |
| S3 | security | LOW | Memory: 20 concurrent turns at about 40 MB each could exceed 512 MiB. | **Fixed:** at most 2 bench turns at a time per instance (a non-waiting semaphore returns 503). |
| S4 | security + policy | LOW | The removal Issue (T2-4) doesn't exist yet, but the ADR said it did. | **Fixed:** the ADR now lists everything to remove and points to R2. Removal Issue #156 opened 2026-12-01 (HR Pending, blocked by #20). |
| S5 | security | LOW | `react-native-audio-api` is linked into every native build. | **Accepted** (owner D-4; mic permission withheld and tested). Its removal is in the removal Issue unless #43 keeps it. |
| S6 | security | LOW | `--quota-project` accepts any project. | **Fixed:** pinned to the bench (dev) project. |
| P1 | policy | — | ESCALATE: is the ARCHITECTURE §6 TTS `us` exception standing or bench-only? D-5's wording didn't settle its scope. | **Owner decided 2026-12-01:** "Permanent exception (Recommended)". The source cell in ARCHITECTURE §6 and D-5 in the ADR quote it. |
| P2 | policy | non-blocking | provider-zero-retention setting 11 overstated the voice guard. | **Fixed:** "any voice that isn't an en-US Chirp 3 HD or Standard voice". The ADR names the code default voice. |
| P3 | policy | non-blocking | The Google STT/TTS rows had no synthetic-only scope (DAT-5). | **Fixed:** both rows say "approved … for synthetic-data benchmarking only (#20, DAT-6)". |
| P4 | policy | non-blocking | The dated 2026-11-22 log entry had been rewritten in place. | **Fixed:** the original was restored, and the closure is recorded in the 2026-12-01 entry. |
| P5 | policy | non-blocking | The Deepgram row said "no key exists until #18". | **Fixed:** it now records the Secret Manager key and the secret reference. |

## Owner items raised by security (before O5 apply with the bench on)
1. Budget alert, Speech/TTS quota caps, and a Deepgram key scope, expiry and balance cap.
2. The plan reads 1 to import, 0 to destroy, 0 to replace. Secret replication is `auto`, matching the console.
3. Setting 9 (STT data logging off), with a dated screenshot.
4. Removal Issue #156 is open (done by the Lead).

## Verified clean (security)
T1, T2, T3, T4, T5 (code caps), T6, T7, T8, T9, T11, T12 and T13, with evidence in the audit return
summarized in `build-log.md`. No new Python package. The npm lockfile adds only `react-native-audio-api`
1.0.2, which has no install script. One existing transitive high (`ws`) is already on `dev`. gitleaks
wasn't installed locally, so it wasn't run; CI runs it.
