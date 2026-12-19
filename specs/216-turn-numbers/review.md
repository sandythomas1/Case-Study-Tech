# Review: #216 turn labels

| # | Source | Severity | Finding | Disposition |
|---|---|---|---|---|
| 1 | Policy | Medium | `report-contract.v1.md` section 9 said the screen shows no number the report doesn't carry, but the label is derived | Fixed: the line now says how the label is derived. No field changed |
| 2 | Policy | Low | `spec.md` and a code comment said a message cut off by the time limit is never graded. A late reply is graded but not shown | Fixed: both corrected. The labels were right |
| 3 | Policy | Low | #38's demo script still expected "You · turn 3" | Fixed |
| 4 | Policy | Low | The report screenshots were missing | Fixed: the browser test's locator was wrong; both screens are now captured at two sizes |
| 5 | Policy | Note | "Based on N turns" counts both speakers, so the labels stop at half that number | Owner's wording decision, not a merge gate |
| 6 | Policy | Note | The handoff contract doesn't require student-then-client order | Accepted: the session service is the only producer, and a server test pins the order |
| 7 | QA | Gap | No label test covered a late reply, a retried reply or a spoken turn | Fixed: QA added one test for all three, and a browser spec |
| 8 | QA | Low | The 1280 px session screenshot has the first label scrolled off | Accepted: the 390 px pair shows all six labels, and the PR now leads with it |
| 9 | QA | Low | #38's edited demo script wasn't run | Accepted: the same label on the same fixture passes in `report-screen.test.tsx` |

Result: no open blocking finding. QA passed both criteria.
