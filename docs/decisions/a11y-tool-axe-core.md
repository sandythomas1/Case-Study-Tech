# Test tool: axe-core

**Status:** Approved by owner 2026-11-30, #24 ("axe-core on web (Recommended)").

## Purpose

Runs automated WCAG checks against every shared component in `apps/student/src/components/` as part
of `npm test`. A component that loses its accessible name, role or state, or that nests interactive
controls, fails the build (Issue #24 AC1).

## Scope

- A `devDependency` of `apps/student` only. It never ships in the app bundle.
- Runs in the jest-expo web project (jsdom), against the DOM that react-native-web renders. Native
  semantics (role, name and state props on Android and iOS) are covered by the RNTL tests in the
  default project. axe cannot inspect native views.
- Colour contrast isn't checked by axe in jsdom, because jsdom doesn't compute styles. The palette
  test in `apps/student/tests/` computes WCAG contrast for every token pair instead (Issue #24 AC3).

## Alternatives considered

- **jest-axe:** a thin wrapper over axe-core. It adds a second dependency for a matcher we can write
  in a few lines.
- **RNTL accessibility queries only:** no new dependency, but they check only what a test asks
  about. axe checks the whole rule set.

## Keeping it current

The version is pinned in `apps/student/package-lock.json`. It's updated with the app's other
dev dependencies.
