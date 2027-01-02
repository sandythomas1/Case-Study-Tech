# 296: Choose the prompted or the tuned persona by a setting

**Outcome:** the owner can switch the client's voice between today's persona and a tuned one, and back, without a code
change. Plan: `docs/decisions/persona-fine-tuning.md`. The Issue holds the acceptance criteria.

## Requirements

- R1. `CST_PERSONA_BACKEND` is `prompted` when it isn't set. Every request is then the same as before.
- R2. `tuned` sends the persona's requests to the tuned model. The body doesn't change: same prompt, history, thinking
  level, length limit and default safety filters. The conduct check and the grader don't change either.
- R3. The setting holds only the tuned endpoint's number. The host, region and project come from the same fixed values
  as today, so no setting can name another host, region or project. It can name
  any endpoint in the development project, so the number is pinned, approved and checked before use (#297).
- R4. `tuned` stops the service at startup, with a clear message, when the endpoint is missing or wrong, or when the
  project isn't the development project.
- R5. Changing `CST_PERSONA_BACKEND` back is the whole rollback. A leftover endpoint number is ignored.
- R6. Terraform pins the endpoint in code, like the models. It refuses `tuned` until an endpoint is pinned.
- R7. Startup logs which persona is running, so the owner can see it.
- R8. `tuned` is refused while a crisis scenario is released, because the crisis client stays untuned.

## Not in this change

Training a model (#297), the test bars (#295), and pointing the persona harness at the tuned model (#295).
