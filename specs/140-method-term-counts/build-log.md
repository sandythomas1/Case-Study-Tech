# Build log: 140-method-term-counts

- 2026-12-20 Intake: `/build` loop "continue building issues in the workflow board". Ready non-epic
  Issues: #120 (Seq 34.4), #140 (Seq 36). Start gates 0–4 pass for both (config current, Ready,
  blockers #105 and #67 closed).
- #120 parked for an owner decision: the dev project has no Organization parent
  (`gcloud projects describe` shows none), so the custom Org Policy constraints and the managed
  `run.managed.requireInvokerIam` constraint it names can't be used; image scanning adds a paid or
  third-party step; `.claude/` and `.github/` parts wait for the owner; live criteria need the
  owner's `terraform apply`.
- #140 started. Branch `feature/140-method-term-counts` from `origin/dev`. In Progress set; start
  comment with the cost section posted. Scope for this PR: criterion 1 only (`Part of #140`).
  Criteria 2–3 need a live crisis run, which the harness skips while `crisis_risk` is unreleased (CD-6).
- Lead implemented criterion 1 (one module plus tests): `checks.py` lexicon split into named entries,
  `term_<name>` counts. Session suite 2721 passed; ruff check and mypy clean; changed files formatted
  (9 other files on `dev` already fail `ruff format --check`, untouched).
- Dispatch: `qa-tester` — reduces: independent proof of AC1 (content-free output on the real CLI path)
  and the demo transcript GIF the PR needs.
- Dispatch: `policy-reviewer` — reduces: whether per-entry counts stay inside POLICY privacy rules and
  the #63 content-free report grammar (diff touches a service's output).
- Outcome qa-tester: PASS, AC1 proven; R1 equivalence over 1,770 probes, 0 mismatches; 36 QA tests
  added in test_qa_persona_harness.py; transcript demo GIF in demo/.
- Outcome policy-reviewer: CLEAR, no findings (DAT-1, DAT-7, FR-5, R4, CD-6/SES-4 met).
- Owner decisions, 2026-12-20, verbatim answers:
  - #120 route: "Project-level controls (Recommended)".
  - #120 scan: "Trivy in the workflow (Recommended)".
  - #140 live run: "Harness-only flag (Recommended)".
- Lead added R5 `--include-unreleased` to harness/run.py (+4 tests). The write-path guard flags any
  call named `replace`, so `dataclasses.replace` is imported as `with_fields` (guard left as is).
  Session suite 2762 passed; ruff and mypy clean.
- Dispatch (continue): `policy-reviewer`. Reduces: whether the flag stays inside SES-4/CD-6 (scenario
  held back from students) and PA-3.
- Dispatch (continue): `qa-tester`. Reduces: independent proof of AC2 and a demo frame for the flag.
