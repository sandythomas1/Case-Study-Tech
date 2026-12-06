# 171 — Build and deploy the session service image from CI

Issue: #171 · Review Depth: Owner decision · Branch: `feature/171-session-image`

## Outcome
A `staging` deploy builds the session service from `services/session`, pushes it to this project's
`practice` repository and runs it. The state-signing key reaches that reviewed image only, never the
`hello` placeholder. This unblocks the #20 speech benchmark.

## Requirements
- R1: The deploy builds `services/session` into `<region>-docker.pkg.dev/<project>/practice/session`.
  The tag is the source's git tree, so unchanged source isn't rebuilt. It does this on every deploy, so
  the image exists before the one-time key step.
- R2: In `development.json`, `sessionImage` is either the digest-pinned placeholder or `"built"` (use the
  image this deploy built). `gradingImage` stays placeholder-only until S12 (#104) is resolved.
- R3: The session rollout is decided from the live service, before anything rolls:
  - target `built` and the key is mounted: roll the built image.
  - target `built` and no key yet: keep the live image and tell the owner to run the one-time key step.
  - target the placeholder and the key is mounted: refuse. The deploy fails before any rollout.
  - target the placeholder and no key: roll the placeholder.
- R4: The deployer gets `artifactregistry.writer` on the `practice` repository only. It gets no secret
  access and no other new role.
- R5: A one-time owner runbook puts the built image and `CST_STATE_SIGNING_KEY` into one revision, then
  brings Terraform in line (`inject_state_signing_key=true`). Every later plan in the #20 runbook keeps
  the key and passes the live image, not `$hello`.

## Acceptance criteria (from #171)
- AC1: A `staging` deploy builds and pushes the session image once per source tree and rolls the service to that digest. Evidence: workflow run log.
- AC2: The validator refuses a tag, a foreign registry or project, and a real grading image. Evidence: tests.
- AC3: After the owner runbook, the session service starts with the key, an approved synthetic account can start a session through the gateway, and an unapproved one is refused. Evidence: transcript.
- AC4: The key is never injected while the session service runs the placeholder. Evidence: runbook order, a guard test and a plan review.

## Non-goals
- A real grading image (S12, #104).
- Pinning secret versions (#104).
- Production (#77).
