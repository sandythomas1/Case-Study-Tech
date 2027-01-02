# Build log: #296

- **Framing:** one service and its Terraform. The plan is settled in `docs/decisions/persona-fine-tuning.md`. The Lead
  builds it. Built in a temporary worktree, because QA of #288 was using the main checkout.
- **Decisions by the Lead**
  - The setting holds the endpoint's number only. The host, region and project come from the same fixed values as today,
    so no setting can name another host, region or project. It can name any endpoint in the development project.
  - The switch is a Terraform variable, like live grading. The endpoint is a pin in code, like the models.
  - A leftover endpoint number is ignored when the setting is `prompted`, so going back is one change.
- **Checks on the tests:** 11 deliberate mistakes, all caught.
- **Terraform:** 26 tests pass. With no endpoint pinned, `tuned` can only be tested as refused, so its wiring was checked
  in a scratch copy with a made-up number: 3 of 3 passed. #297 adds that test for good when it pins one.
- **CI runs no Terraform tests,** so the session service's tests check the pin too.
- **Not verified:** a real call to a tuned endpoint. None exists before #297.
- Dispatch qa-tester: does any setting, or mix of settings, change a request that should stay the same?
- Dispatch policy-reviewer: does it hold the limits in the plan, and do the documents agree?
- Dispatch security-reviewer: can a setting send session content to another host, project or region?
- policy-reviewer on d0e4311: one blocking finding, in the documents. The governance record didn't name the new pin and
  switch. Fixed. It also saw that `tuned` would serve the crisis client, which the plan keeps untuned. The service now
  refuses the two together (R8).
- security-reviewer on d0e4311: nothing blocking, one MEDIUM. Nothing checks a tuned endpoint for request logging. It is
  now a condition in the runbook and a requirement of #297. The remaining risk is in the governance record. About
  200,000 endpoint values tried, and no address left the project or the region.
- qa-tester on d0e4311: PASS, 4 of 4. 226 calls and 78,120 mixes of settings. Added `test_qa_persona_backend.py`. Four
  gaps in the runbook, all fixed.
- **Limit on criterion 3:** startup checks the number's form, and makes no network call. A well-formed number that names
  no endpoint starts, and each turn then fails with `persona_unavailable`. The runbook's first session shows it.
- QA re-check on f1a2736: PASS. Same 406 requests with the setting off. One more test for the crisis guard.
- After these fixes: 2,903 tests pass. 13 deliberate mistakes are each caught.
