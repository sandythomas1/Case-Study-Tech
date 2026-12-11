# Review: 057-figma-reference

Review depth: Standard · Diff: docs only (`docs/design/figma-reference/**`, this spec folder, the active plan).

## Reviewers routed
- qa-tester (verify): every AC proven independently, see `verification.md`. 5/5 PASS.
- Skipped, with reason: policy-reviewer (docs-only diff with no behavior change, per the CLAUDE.md agent
  table), ux-language-advocate (records approved copy and changes none; the discrepancy log is the UX
  output), security-reviewer (no sensitive surface; QA's secrets/PII scan of docs and PNGs was clean).

## Findings and dispositions
| # | Severity | Finding | Disposition |
|---|---|---|---|
| 1 | Medium | D-7 covered only the radar's fixed accessible name; the drawn polygon is hard-coded too, so the crisis report plots F at about 4 while the list shows 1 | Fixed by the Lead: D-7 now covers the shape and the name, with captures and SDD figures |
| 2 | Low | `tokens-assets.md:3-4` shortened hashes had the wrong endings | Fixed: `…d9dba0` and `…0f20c9`, matching README |
| 3 | Low | D-27, D-28, D-32, matrix row 21 and README step 5 named closed #21 as wording owner | Fixed: they now cite the proposed `rubric/anchor-spec.v1.md`, with its Beginning…Advanced labels as the placeholder |
| 4 | Info | Capture 15 (conduct warning) was mapped to Fig. 9, which doesn't draw it | Fixed: matrix row 15 and the README figure map cite §6.3 US-06 text |

No blocking finding is open.

## For the owner
Open items this reference surfaces but does not decide (each has a discrepancy id and an owner Issue):
native dependencies for fonts, SVG and the share sheet (future Issues); report contract D-3/D-5;
retention wording D-39; the transcript-notice screen, which has no owning Issue; D-8 format-choice UX
(#29); D-17 timer thresholds (#32). POLICY cites the SDD `.docx` path, but only the PDF is tracked.
