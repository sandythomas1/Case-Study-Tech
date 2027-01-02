# Build log: #296

- **Framing:** one service and its Terraform. The plan is settled in `docs/decisions/persona-fine-tuning.md`. The Lead
  builds it. Built in a temporary worktree, because QA of #288 was using the main checkout.
- **Decisions by the Lead**
  - The setting holds the endpoint's number only. The host, region and project come from the same fixed values as today,
    so no setting can send a session anywhere else.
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
