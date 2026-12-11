# 057 Figma reference handoff

Issue: #57 (child of #56) · Review depth: Standard · Branch: `feature/57-figma-reference` from `dev` (bddc3b8)

## Outcome

Implementers get one revision-pinned design handoff. It maps every approved screen and state to a
route, an owner Issue and its control destinations, with reference captures and a token/asset
inventory, so visual work starts without waiting for rubric approval (#21/#47).

## Sources (approved baseline)

- Figma Make prototype "Interactive UI Mockup for CaseStudy Tech", file key `liPGx5kd9Cb6LeVcHHgddH`:
  https://www.figma.com/make/liPGx5kd9Cb6LeVcHHgddH/Interactive-UI-Mockup-for-CaseStudy-Tech.
  It is a Make file, so it has no Design frames or node URLs. Its revision is pinned by the SHA-256 of
  each source file, fetched through the Figma connector on 2026-11-30. The owner approves that
  revision by approving the PR.
- SDD v1.0 (October 4, 2026) §6.1–6.3, Figures 2–10:
  `output/CSCI_5520_CaseStudy_Tech_Software_Design_Document_Final.pdf`, which is already tracked.

## Requirements

- R1. Record the approved revision: Make URL, file key, fetch date and the per-file SHA-256 manifest;
  the SDD path and its git blob hash. Make no Design-frame URLs.
- R2. A screen × state × platform matrix. It covers every prototype `Screen`, `ReviewState`, dialog and
  `FlowTarget`, each mapped to an SDD figure, the US-01–US-09 journeys, an app route (README
  navigation table, or "new route" with its proposed path), an owner Issue (from `gh issue list`) and
  the back, cancel, retry and exit destinations, including the explicit crisis opt-in.
- R3. Reference captures of each screen and state at web 1280×800, iOS 390×844 and Android 412×915,
  rendered from the pinned source with a local Vite run.
- R4. An inventory of tokens and assets: colors with their contrast pairs, typography, spacing, radii,
  breakpoints, focus style, component states, icons and avatars (inline SVG), font licences
  (Google Fonts, OFL) and the use permitted for local assets. It names the accessible primitives #24
  owns.
- R5. A discrepancy and decision log. It separates the approved baseline from:
  - known defects: the score-ring `%` comes out, because scores show 1.0–5.0 with one decimal
    (PA-8, POLICY SCO-9); history shows the empty state alongside populated rows;
  - accessibility and native adjustments: input borders need ≥3:1 (WCAG 1.4.11), plus other findings;
  - unresolved assessment wording, kept as contract placeholders owned by #21/#35/#47/#59.

## Acceptance criteria (Issue #57)

- AC1. An accessible approved Figma/SDD revision is recorded with actual source links and reference captures.
- AC2. Every Figure 2–10 screen/state and every US-01–US-09 journey maps to a route, an owner Issue and the expected control destinations.
- AC3. Shared visual tokens and assets, and the relevant platform and component states, are inventoried.
- AC4. Known defects, required accessibility/native adjustments and unresolved assessment wording are explicitly documented.
- AC5. Implementers can start visual work without awaiting rubric approval or numerical-grading calibration.

## Non-goals

- No screens, services or grading. No app code changes.
- No settling of assessment policy, which stays with #21/#35/#47.
- No copying the prototype code into the app.
