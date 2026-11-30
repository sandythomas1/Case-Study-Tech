# Verification: 057-figma-reference (T6)

Verified 2026-11-30 on `feature/57-figma-reference` (base `bddc3b8`). This is a docs-only change, so there
is no lint, typecheck or unit suite to run. QA rechecked every claim on its own: hashes, PDF pages, prototype
wiring, Issue numbers, contrast and links. It changed nothing under `docs/design/figma-reference/`.

| AC | Proof (doc, capture or check) | Command | Result | Evidence |
|---|---|---|---|---|
| AC1. Accessible approved Figma/SDD revision with real source links and reference captures | `README.md` §Approved revision, `captures/INDEX.md`, 90 PNGs | `sha256sum` over `scratchpad/make-source/**` vs `make-sha256.txt` and README table; `git ls-files -s`, `git hash-object`, `sha256sum`, `pdfinfo` on the SDD PDF; PNG IHDR and INDEX cross-check script; `grep` for `node-id`, `figma.com/design`, `/file/` | PASS | All 10 Make file hashes and byte counts match README:30-39. The local render (`make-run/src`, `index.html`) has the same hashes, so the captures come from the pinned source. SDD blob `b420041a…10d8` = `git hash-object`. SHA-256 `0d44b2df…2192` matches. 1,587,495 bytes, 20 pages. Figure pages (Fig. 2 p11 … Fig. 10 p17) and §6.1–6.3 pages match `pdftotext`. 90 PNGs: widths 1280/390/412. Every "Viewport" shot has its viewport height. Byte counts match INDEX, total 6,209,479. The only URL is the Make URL. The Issue's share `t=` token was dropped. There is no Design-frame or node URL. Limit: the Make hashes were checked against the author's fetched copy in the scratchpad. QA did not fetch again from Figma. |
| AC2. Every Fig. 2–10 screen/state and US-01–US-09 maps to a route, owner Issue and control destinations | `screen-state-matrix.md` rows 01–30, Flow targets, US coverage, missing states | `gh issue view` for 31 cited Issues; reading the `App.tsx` handlers; `pdftotext` of §6.3; routes compared with `apps/student/README.md` | PASS | Every `Screen` (13), `ReviewState` (9), `FlowTarget` and both dialogs have a row. QA spot-checked 14 rows against the `App.tsx` handlers, and all match: rows 04/05 (opt-in, back, starts disabled), 07, 09, 12, 16, 19, 23, 24, 27, 29, 30, the shared nav leave guard, and the Flow targets incl. `leave` and `signin`. The US→figure map (3 / 3,4 / 4,5 / 5 / 9 / 9 / 6,7 / 6,8 / 8) matches the SDD §6.3 table. Routes match the student README navigation table. All cited Issues exist (#17, #21, #25, #46, #59, #72 closed; the rest open). |
| AC3. Shared tokens/assets and platform/component states inventoried | `tokens-assets.md` | `qa/cr.mjs`, `qa/cr2.mjs` (WCAG 2.x); `grep` of the hex values in `index.css`/`App.tsx` | PASS | QA recomputed 41 contrast ratios, and all match. Examples: inputBorder 3.83/4.12/3.44/3.78/4.00/3.55/3.45, ink/ivory 10.85, muted/disabled 5.01, teal/sage 5.68, amber-ink/amber 5.89, border/ivory 1.39, `#4285F4`/white 3.56. The white-70% overlays give 11.04–11.19 and 6.56 with 8-bit compositing. All 15 tokens and the literal and avatar hexes exist in the source. Also confirmed in the source: 14 icons, one `@media (max-width:700px)`, the focus box-shadow, reduced motion, the Google Fonts import and React-only deps. The #24 primitives are named (tokens-assets.md:261-274). |
| AC4. Known defects, a11y/native adjustments and unresolved assessment wording documented | `discrepancies.md` (b) D-1–D-12, (c) D-13–D-26, (d) D-27–D-38, (e) D-39 | Captures `web-20`, `ios-25` viewed; `App.tsx` `Feedback`/`History` | PASS | D-1 covers the ring "75 %": the percent comes out and the overall shows 1.0–5.0 with one decimal (PA-8, SCO-9, both present in the plan and POLICY). D-2: the empty card shows under the populated rows (`History` always renders it, as seen in `ios-25`). D-13: WCAG 1.4.11 input border, decided as `#6F817A`. D-14–D-26 cover a11y and native. D-27–D-38 are assessment placeholders owned by #21/#35/#37/#38/#47/#59. Two non-blocking gaps are listed below. |
| AC5. Visual work can start without rubric approval or calibration | `README.md:91-93`, `discrepancies.md:94-97` and every (d) status | Text check in the demo spec | PASS | "You do not need to wait for rubric approval or calibration to start visual work." "Do not wait for rubric approval (#21) or calibration (#47)." Each D-27–D-38 reads "Placeholder; visual work proceeds with layout" and names the contract field or fixture. |
| Links | All five markdown files | `qa/links.py` (relative paths + GitHub-style anchors) | PASS | 203 relative links and anchors resolve, 0 broken. The backticked paths exist (`report/report-contract.v1.md`, `report/fixtures/v1/`, `docs/decisions/transcript-storage.md`, `apps/student/README.md`, `apps/student/package.json`). |
| No secrets/PII | Docs and captures | `grep` for keys, tokens, emails and user paths; PNG chunk scan; 9 PNGs opened | PASS | The only email is the synthetic `student@example.com`. The PNGs carry only IHDR, IDAT and IEND, with no text or EXIF chunks. The opened captures show only synthetic clients (Alex, Jordan, Sam) and "Demo student". |

## Findings (non-blocking)

1. **Medium:** `discrepancies.md:63` (D-7) covers only the radar's fixed accessible name. The drawn
   polygon is hard-coded too: `RadarChart` uses fixed `points`. So on the crisis report, F is plotted at
   about 4 while the list shows 1 / 5 (captures `*-22`, also SDD Fig. 7 and the Fig. 10 Android panel).
   Extend D-7, or add a defect, so #38 draws the shape from the same levels as the list.
2. **Low:** `tokens-assets.md:3-4` gives wrong shortened hashes. `index.css` is written `63e318bf…faddb5`,
   but the real hash ends `…d9dba0` (`faddb5` is the ending of `vite-env.d.ts`). `App.tsx` is written
   `5bb44b4b…72cf`, but the real hash ends `…0f20c9` (`72cf` is the ending of the blank PNG). The full
   hashes in README are correct.
3. **Low:** #21 is closed and released, and `rubric/anchor-spec.v1.md` (status: proposed) already has the
   level labels Beginning–Advanced. D-27, D-28 and D-32 (`discrepancies.md:101,102,106`),
   `screen-state-matrix.md:60` and `README.md:92` still name #21 as the owner of the open wording.
   They could cite the proposed anchor-spec labels as the current placeholder values.
4. **Info:** `README.md:66` and `screen-state-matrix.md:54` map conduct-warning (capture 15) to Fig. 9.
   Fig. 9 shows only four panels (interrupted, lost, conduct ended, grading failed). The banner appears
   only in the §6.3 US-06 text, which cites Fig. 9.

## Demo

`specs/057-figma-reference/demo/057-figma-reference.gif`: 24.5 s, 6,226,808 bytes, 800 px wide at 6 fps,
because the encoder's size ladder brought it under 8 MB. The full-quality
`057-figma-reference.webm` is 7,918,142 bytes. It shows AC1–AC5 in order: the README revision table
with the App.tsx and PDF hashes highlighted, a gallery of 4 captures, matrix rows, the contrast table
and #24 primitives, D-1/D-2/D-13, and the placeholder rules. The script renders the handoff markdown
locally and asserts each AC's text, including the live-computed App.tsx and PDF SHA-256, before it
moves on. All five checks passed. The script is in the QA scratchpad, not in the repo, because this
docs-only change has no Playwright harness. QA viewed frames at 0 s, 8 s, 6.5 s, 20 s and the end.
Not published to `pr-media`.

## Lead follow-up (2026-11-30)

All four defects above were fixed in the docs after QA (see `review.md`). The changes are text only:
D-7's scope, two shortened hashes, the wording-owner citations and the capture-15 figure mapping. No AC
verdict changes.
