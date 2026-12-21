# Spec: Cross-platform parity and release builds (#69)

> **Status:** clarified · **Owner:** Sandy · **Date:** 2026-12-14 · **Issue:** #69 (Standard review) · Milestone 4

## Problem
The product ships one Expo codebase to web, iOS and Android (RC-14). Nobody has checked that the core flow
behaves the same on each platform, and CI produces no release build that could be handed to a store or a
host. On-device PDFs differ by platform in fonts, page breaks and the share flow (IR-4).

## Scope decisions (owner, 2026-12-14, verbatim)
- "Web + Android emulator": the parity checklist runs on web and on an Android emulator release build. iOS
  is an owner device check (this Windows machine can't build or run iOS).
- "Unsigned AAB in Actions (Recommended)": CI builds an unsigned Android App Bundle. No signing secret in the
  repository or the workflow; the owner signs it later with a key they hold.

## Requirements
1. R1 A parity checklist for the core flow (sign-in and library, preparation, text and voice session,
   report and PDF export, history, account deletion) under `docs/release/`.
2. R2 The checklist is run on web and on Android with synthetic test accounts. The iOS column stays as an
   owner device check.
3. R3 The exported PDF is checked per platform: fonts, page breaks, the share or print flow.
4. R4 A CI workflow produces the web production build and the unsigned Android release bundle as artifacts,
   on manual dispatch and on pushes to `staging`. It reads no secret, deploys nothing and publishes nothing.
5. R5 A guard proves the bundle carries no signature before it is uploaded; tests cover the guard and the
   workflow's invariants (read-only permissions, no secrets, pinned actions, triggers).
6. R6 A release checklist under `docs/release/` records results and how the owner signs the bundle. Each
   gap is filed as a bug.

## Acceptance criteria (Issue)
- [ ] AC1 The parity checklist is complete on all three platforms, with evidence from synthetic sessions. (iOS: owner)
- [ ] AC2 The PDF export is verified on all three platforms. (iOS: owner)
- [ ] AC3 CI produces the web and Android release builds, and the repository holds no signing secret.

## Non-goals
iOS distribution (#50), the accessibility audit (#45), Figma fidelity (#60), deploys and store publishing (AG-9).
