# Spec: Accessibility audit of the core flow (#45)

> **Status:** clarified · **Owner:** Sandy · **Date:** 2026-12-14 · **Issue:** #45 (Standard review) · Milestone 4

## Problem
Students must be able to finish a practice session with assistive technology, independently of the
simulated client's AI voice (RC-12), and the web build must meet WCAG 2.2 AA (RC-11). Nobody has run the
whole core flow end to end with a keyboard or a screen reader yet.

## Scope decision (owner, 2026-12-14)
- "Web + Android emulator": web keyboard-only + screen-reader semantics, and TalkBack on the Android
  emulator. iOS VoiceOver can't run on this Windows machine; it stays an open device check for the owner.
- "Drop the #34 link (Recommended)": the audit covers the two shipped scenarios (`routine_intake`,
  `resistant_client`). Crisis screens are re-audited under #34.

## Functional requirements
1. R1 The core flow (sign-in → library → preparation → text session → end → report → export → history →
   account/deletion) completes with the keyboard only on web: every control is reachable, operable and
   has a visible focus indicator; no keyboard trap.
2. R2 Every screen and state in the flow has an accessible name/role/state tree a screen reader can use.
3. R3 Timer warnings, the conduct warning and error states are announced (web: live region or focus
   move; Android: TalkBack announcement).
4. R4 Text mode and the controls stay usable when AI speech output or microphone access is unavailable.
5. R5 A WCAG 2.2 AA review of the web build is recorded under `docs/`, with no open AA failure.
6. R6 The core flow completes with TalkBack on the Android emulator.
7. R7 Blocking defects found are fixed, with regression tests.

## Acceptance criteria (Issue)
- [ ] AC1 The core flow completes with VoiceOver, TalkBack, and keyboard-only on web. (VoiceOver: owner device check)
- [ ] AC2 Timer warnings, the conduct warning, and error states are announced.
- [ ] AC3 A WCAG 2.2 AA review of the web build is recorded with no open AA failures.

## Non-goals
Figma fidelity (#60), platform parity and release builds (#69), crisis screens (#34), iOS distribution (#50).
