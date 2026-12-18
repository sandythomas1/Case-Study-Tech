# Keep secrets server-side and enforce encrypted transport (#23)
Branch: feature/23-secrets-transport · Lead run: 2026-12-18 · Status: verifying
Intent: prove RC-06 and close the gaps: plain HTTP refused, secret scan catches a key in a compiled bundle, a provider key rotates with no client release, credentials never logged.
Change surfaces: CI check script, infra static tests, operator scripts, runbook. No service, contract, IAM or workflow change.
Likely touch points: scripts/ci/check_client_vendor_free.py, infra/transport-secrets.test.mjs, infra/accounts/{check_gateway,bootstrap_identity_secret}.py, docs/runbooks/key-rotation.md, docs/CI.md.
Coordination: none. #76 is in apps/student/src, #187 is in CLAUDE.md and .claude.
