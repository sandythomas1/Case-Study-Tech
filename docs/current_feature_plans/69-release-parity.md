# Cross-platform parity and release builds (#69)
Branch: feature/69-release-parity · Lead run: 2026-12-14 · Status: verifying
Intent: parity checklist for web, Android and iOS; web and unsigned Android release builds in CI with no secret; PDF export checked per platform; gaps filed; signing left to the owner.
Change surfaces: CI (new release workflow and guard script), docs (release and parity checklists, CI tool records), apps/student/.gitignore.
Likely touch points: .github/workflows/release-builds.yml, scripts/ci/release_build_checks.py, docs/release/*, docs/CI.md, docs/decisions/ci-tool-{upload-artifact,gradle}.md.
Coordination: Android parity waits for the Android OAuth client (owner). iOS is an owner device check. .github change waits for the owner's review.
