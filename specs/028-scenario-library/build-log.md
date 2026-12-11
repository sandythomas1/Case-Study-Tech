# Build log: #28 Scenario library screen

Lead run: 2026-11-30 · Branch: `feature/28-scenario-library` from `origin/dev` (431fd44)

## Phase 0: Intake

- Input: "continue working on issues in milestone 2". Next startable Issue in Update #2 is #28
  (the other five open Issues are blocked).
- issue-workflow Start gates:
  - 0. Config current: `git diff --quiet origin/dev -- CLAUDE.md .claude` exit 0, no untracked files. Pass.
  - 1. Issue read.
  - 2. Human Review: Reviewed (set 2026-11-24 on the owner's instruction, quoted on #28). Pass.
  - 3. Status: Ready. Pass.
  - 4. Blockers #75, #58, #27, #25 all CLOSED. Pass.
  - 5. No open OD on #28. Note: #140's criterion "`crisis_risk` isn't released while this Issue is
    open" concerns the release flag in `crisis_risk.toml` (owner set `released = true` on 2026-11-23).
    #28 only reads the flag and never changes it, so this is no conflict for #28. Flagged in the brief.

## Phase 1: Frame

- Finding: the session service has `Catalogue.library()` (built by #27 "for the library (#28)"), but
  no HTTP endpoint or gateway route exposes it. The app may call only the gateway (ARCHITECTURE §5),
  and the library must hide any scenario whose release flag is off (plan line 149, CD-3).
- A new endpoint plus a gateway route is a new contract → project CLAUDE.md "Stop and ask:
  Architecture". L2 DECISION NEEDED sent to the owner (data source for the library).
- **Owner decision (2026-11-30), verbatim choice:** "New GET endpoint (Recommended)": add
  `GET /v1/scenarios` to the session service and gateway, same identity and approval check, returning
  `Catalogue.library()`.
- Board: #28 → In Progress; start comment posted (issuecomment-7300506742).
- Finding 2 (sources conflict): Figma Fig. 3 names the clients Alex (routine), Jordan (resistant),
  Sam (crisis) (`tokens-assets.md:320-322`). The #67 persona prompts, which own client names
  (`specs/027-scenario-configs/spec.md:40`), say Jordan (routine), Alex (resistant), Riley (crisis).
  Scenario config has no client name. L2 DECISION NEEDED sent (UX + conflicting sources).
- **Owner decision (2026-11-30), verbatim choice:** "Persona names (Recommended)": add `client_name`
  (Jordan, Alex, Riley) to the three scenario configs and show it as the card heading.
- spec.md, tasks.md and `docs/current_feature_plans/028-scenario-library.md` written.

### Roster and routing
- `implementer` (frontier: auth-guarded API route): T1–T5. Routing: "Turns the decided endpoint,
  config key and screen into tested code across two components."
- `ux-language-advocate` (design, now): "The loading, error, empty and intro-count wording isn't
  drawn in Fig. 3. What should a student read in each?" Review again on screenshots in Phase 5.
- `qa-tester` (Phase 5): "Proves AC1–AC3 with evidence, screenshots and the demo GIF."
- `security-reviewer` (audit, Phase 5): mandatory. New authenticated route + gateway route. "Does
  the new route keep the approval guard, leak nothing unreleased, and add no exposure at the gateway?"
- `policy-reviewer` (Phase 5): project CLAUDE.md requires it for a service, contract and
  user-visible diff.
- Skipped: architect (one read route in an existing pattern; I wrote tasks), domain-expert (no
  domain rule changes; names come from #67), product-owner (Issue and decisions are clear), critic.

## Phase 2/4: Dispatch
- Dispatch: implementer, batch 1 (T1–T3), and ux-language-advocate (design), in parallel.
- Outcome, ux-language-advocate (design): PASS. ui.md written. The loading, error, empty and intro
  copy, plus per-card spoken labels ("View scenario: Jordan, Routine intake"; the crisis label adds
  the badge text). It found a small `Button`/`ScenarioCard` gap: there is no accessible-name prop. That
  goes into T5.
  - Lead resolved as L1, not escalated: the intro follows the count. With three released (today) it is
    exactly the Fig. 3 sentence. The counted form shows only after an owner flag change, and it
    avoids stating a false number.
- Outcome, implementer batch 1: DONE. T1–T3 are ticked. Session pytest gives 1519 passed; ruff and mypy are clean;
  the CI unittests pass (197 OK). L1 notes for reviewers:
  - The route reads `sessions.catalogue.library()` through a new read-only property, instead of a
    `create_app` argument, so the library and session start share one catalogue.
  - The #31 guard test "no route names a scenario" is narrowed to "the only one is GET /v1/scenarios".
  - A new test ties each `client_name` to its #67 prompt.
  - L0: the implementer mojibaked the en dashes in tasks.md, and the lead repaired them. No other file is affected (grep).
- Dispatch: implementer batch 2 (T4, T5) via SendMessage. Same routing sentence.
- Outcome: PARTIAL. It hit its 60-turn limit with no report, so I continued it via SendMessage.
- Outcome, implementer batch 2: DONE. T4 and T5 are ticked. npm test passes 783/783 (31 suites), and lint and
  typecheck are clean. Route param is `scenario` (`/library/preparation?scenario=<id>`), for #29. A
  403 on access goes through the existing `protectedRequest` → `accessRevoked` path. `useDocumentTitle`
  moved into components/. ScenarioCard gained equal-height layout and a spoken badge.

## Phase 5: Verify
- Dispatch, in parallel:
  - qa-tester (T6). Routing: "Proves AC1–AC3 with evidence on web and the iOS and Android sizes,
    plus screenshots and the demo GIF."
  - security-reviewer (audit). Routing: "Does the new authenticated route and gateway path keep the
    approval guard, leak no unreleased scenario, and add no exposure? Is the narrowed #31 guard
    test still a real guard?"
  - policy-reviewer. Routing: "Does the diff respect ARCHITECTURE §5–§8 and POLICY for a new
    contract and user-visible text?"
- ux-language-advocate (review) follows once the QA screenshots exist.
- Outcome, security-reviewer: CLEAR, nothing blocking. The approval guard, double identity check, no-store, query
  refusal, released-only output, gateway parity and fail-closed app handling all hold. The narrowed
  guard test is still a real guard: the exact route allow-list catches any new route.
  - One LOW: a GET body is ignored, not refused, which differs from R3's "takes no body". Accepted with
    reason: the body goes through the 1 MiB cap, is never read by the handler, and changes nothing. Spec R3
    now says "ignores any body".
- Outcome, policy-reviewer: ESCALATE. AG-6, CD-3, ACC-7, SES-1/2, DAT, ARCH §5/§8 and terms all hold.
  - ESCALATE (AGT-1, sources conflict): open #140 says "`crisis_risk` isn't released while this Issue is
    open", but the flag is `released = true`, and #28 AC1 needs three cards. My Phase 0 call of "no
    conflict for #28" was the wrong call: the release flag is the owner's, and a reviewer ESCALATE is never
    settled by the lead. Sent to the owner as DECISION NEEDED. The PR waits.
  - Non-blocking: the ARCHITECTURE §3 table didn't mention the new route. Fixed: the session-service row
    and the gateway row (the gateway row was stale: "Built for accounts only").
- **Owner decision D3 (2026-11-30), verbatim choice:** "Keep it on (Recommended)". Record on #140 that
  its criterion means "no real students until the #70 release gate", and #28 ships with three cards.
  Comment posted on #140.
- Outcome, qa-tester: PARTIAL (hit its 40-turn limit with no report), so I continued it via SendMessage.
- Outcome, qa-tester: PASS, AC1–AC3 proven.
  - Checks: session 1519 passed; CI 197 OK; app 785/785 (adds library-android.test.tsx); e2e 18/18. Lint
    and typecheck clean.
  - Screenshots and demo GIF are in specs/028-scenario-library/.
  - Notes: four visual differences from Figma, passed to UX. An unknown scenario id rejects the whole list.
- Lead call (L1): an unknown id from the server shouldn't empty the library for app builds that predate
  it. Degraded beats broken. Fix: skip items with an unknown id. Every known item stays strictly parsed;
  a malformed known item or a duplicate still rejects the list. Routed to the implementer.
- Dispatch, in parallel:
  - ux-language-advocate (review), continued. Routing: "Do the running screens match ui.md and Fig. 3, and
    are the four visual differences QA found acceptable?"
  - implementer (fix, continued). Routing: "Make the library tolerate a future scenario id without
    weakening the strict parse."
- Outcome, ux-language-advocate (review): CHANGES_NEEDED, one BLOCKING finding.
  - BLOCKING: the crisis badge doesn't wrap, and at 390 px it runs about 4 px past the card edge, more at 320 px
    (ScenarioCard.tsx:59-66; WCAG 1.4.10 and 1.4.4). Routed to the implementer as fix round 1 item 2. QA
    then recaptures 390 px and adds 320 px.
  - The four Figma differences are acceptable: the outlined button (contrast), no sparkle (decorative), the
    per-tone eyebrow (text carries the meaning), and the bottom tab bar (#17 owns the top bar).
  - Everything in ui.md matches the build.
- Outcome, implementer fix round 1: DONE, both items.
  - Unknown ids are skipped, and everything else is still strict.
  - The badge has flexShrink 1, minWidth 0 and centred text, and the avatar keeps its size.
  - npm test 794/794; lint and typecheck clean.
- Dispatch: qa-tester (re-check, continued). Routing: "Show in the real browser that the badge wraps at
  320 and 390 px, and that the e2e suite and demo still pass after the fix."
- Outcome, qa-tester re-check: PASS.
  - npm test 794/794, lint and typecheck clean, e2e 27/27, demo 3/3.
  - The badge sits inside its card at 320, 390, 412 and 1280 px.
  - The demo was re-recorded from the fixed build.
  - One cosmetic note (O3): at 1280 px the crisis badge breaks at "opt-" / "in". The lead checked the
    1280 capture and deferred it with reason (review.md #6).
  - I didn't re-engage UX: QA's 320 and 390 px crops show the badge wrapping inside its card, which was
    its only blocking finding.
- review.md written. No finding is still blocking.

## Phase 6: Ship
- Commit only #28's files. Excluded:
  - `specs/028-scenario-library/demo/`, because the media goes to pr-media;
  - `docs/current_feature_plans/028-scenario-library.md`, the process file, deleted after merge;
  - the unrelated `output/` changes, the specs/058 log and other specs' demo folders.
- Shipped: commit bcb1cf5, PR #151 into dev, media on pr-media at 4b52804. Board → Agent Review;
  progress comment issuecomment-7301436537.
- CI on #151: every #28 job passed. The Student app job failed at `npm audit --audit-level=high`:
  GHSA-ghv9-86vm-4v8m (cross-spawn < 7.1.0, critical) was published 2026-12-01 02:58 UTC, after dev's
  last green run, so it fails every branch. Not #28's change. L2 DECISION NEEDED sent.
- **Owner decision D4 (2026-11-30), verbatim choice:** "Separate chore PR (Recommended)".
  - PR #152 (`chore/cross-spawn-7.1.0`) bumps cross-spawn to 7.1.2 in the lockfile, +3/−3. I edited
    it by hand because `npm update` on Windows also dropped the Linux-only `@emnapi/*` entries.
  - Checks: audit exit 0, npm ci, lint, typecheck, and npm test 665/665.
  - **Owner decision D5 (2026-11-30), verbatim choice:** "You merge it now (Recommended)". It covers
    this one chore merge only. Merged at 7c8d145, and dev is merged into this branch to re-run CI.

## Phase 7: Learn and close
- Lessons appended to `memory/lessons/2026-11.md`:
  - A flag another open Issue governs is a conflict at intake, not later
  - A client allow-list of server ids must skip unknown ids, not reject the list
  - Agents hit maxTurns on two-component batches and on Playwright QA
  - `npm update <pkg>` on Windows prunes other platforms' optional lockfile entries
- Final roster: implementer, ux-language-advocate, qa-tester, security-reviewer, policy-reviewer.
  Skipped: architect, domain-expert, product-owner, critic.
- Dispatches: 11 in total.
  - implementer 4: batch 1, batch 2, its continuation, fix round 1
  - ux-language-advocate 2: design, review
  - qa-tester 3: verify, its continuation, re-check
  - security-reviewer 1
  - policy-reviewer 1
- Owner decisions: D1 data source, D2 client names, D3 crisis flag, D4 chore PR, D5 merging #152.
