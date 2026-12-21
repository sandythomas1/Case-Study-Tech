# Grading service

Separate, transient completed-transcript grading application (#35, DD-02). Consumes the #66
completed-session handoff contract, asks the pinned #65 Agent Platform grader for evidence and
provisional judgments, enforces the immutable #21 anchor rules in deterministic code, and
validates every emitted report against the #59 report contract.

**Status:** offline/synthetic development build only. Production defaults return `narrative_only`
feedback with no numerical scores and no persistence.

## Report contract v2

Every report this service emits, `failed` included, is `cst.report` **2.0.0**
(`report/report-contract.v2.md`), and `reporting.validated()` refuses any other major. Scoring
policy version is `1.2.0` (see Grounded feedback). v2 adds the crisis safety result `not_determined`. The `#37`
`CrisisAssessor` owns the verdict, and the grader only cross-checks it against its own
scenario-specific outcome, in `narrative_only` too:

| Crisis verdict | Scenario-specific category | Report |
|---|---|---|
| `not_demonstrated` | any (forced to level 1) | `safety_not_demonstrated` (or `narrative_only` carrying it) |
| `met` | rated | `scored` or `insufficient_evidence` (or `narrative_only`) with `met` |
| `met` | abstained | `failed` / `grading`: disagreement |
| `not_determined` | abstained | `insufficient_evidence` (or `narrative_only`) with `not_determined` |
| `not_determined` | rated | `failed` / `grading`: disagreement |
| missing or invalid | any | `failed` / `grading` |

`not_determined` never reaches a score record: `ScoreCandidate.safety_result` is only `met`,
`not_demonstrated` or `None`, and `score_candidate()` refuses anything else. History stays at
`cst.history` 1.x. The student app reads v1 until `#38` accepts 2.x, so this service must not be
wired to it before then.

## Layout

| Path | What it is |
|---|---|
| `cst_grading/contracts.py` | Read-only boundary to `cst_session.handoff`, `cst_session.scenarios`, `rubric/anchor-spec.v1.json`, and `scripts/ci/check_report_contract.py` |
| `cst_grading/models.py` | Strict `extra="forbid"` provisional proposal and safety schemas, plus `strict_json` |
| `cst_grading/ports.py` | Protocols for provider (`Grader`), `#36` semantic attestation, `#37` crisis assessment, and `#40` score receipt (all unavailable by default) |
| `cst_grading/policy.py` | Pure deterministic citation traceability, category eligibility, harm caps, adjacent/unresolved conflict handling, crisis precedence, and RC-17 exact arithmetic |
| `cst_grading/calibration.py` | Exact-configuration `#47` key fingerprinting and default-empty approval registry |
| `cst_grading/provider.py` | Pinned `gemini-4-argon` (`us` multi-region `.rep.` host) REST adapter with closed request allowlist, streaming byte limit, a 100 s model-call deadline (#264), and no failed-body reads |
| `cst_grading/prompts/grader.v1.txt` | Separately versioned grader prompt; never reuses persona prompts |
| `cst_grading/reporting.py` | `#59` report assembly/validation, future scores-only `#40` candidate projection, and compatibility comparison helpers |
| `cst_grading/application.py` | Byte-entry `GradingApplication.grade(body: bytes)` orchestration and closed failure translation; the whole grade has 110 s, inside the 120 s grading request of the AD-3 chain (`tests/test_deadline_chain.py`) |
| `cst_grading/privacy.py` | Rejects vendor debug logging env vars and silences HTTP/Google/gRPC client loggers |
| `cst_grading/content_free_log.py` | Byte-identical copy of `services/accounts/cst_accounts/content_free_log.py` (#63) |
| `cst_grading/main.py` | FastAPI `app_factory`: `GET /health`, `GET /ready` and `POST /v1/grade` (#68), request limits, fixed error codes, native OTel disabled |
| `cst_grading/caller.py` | AG-7 in-service caller check: Google ID token, cached Google certificates, session identity only |
| `tools/live_check.py` | G9 (#213): grades the synthetic MVP fixtures through the real model and prints report states only. Operator tool, not in the image; see [the deploy runbook](../../docs/runbooks/session-grading-deploy.md) 6.2 |
| `Dockerfile`, `Dockerfile.dockerignore` | Image built from the repo root; allowlisted context (see below) |

## Live route (#68)

`POST /v1/grade` grades one completed session for the session service only.

- **Request:** the #66 `encode_handoff` bytes as the body (`Content-Type: application/json`), at most
  5 MiB (the #66 maximum), no query string, and the session's Google ID token (audience = this
  service's URL) in two headers:
  - `X-Serverless-Authorization: Bearer <token>`: Cloud Run IAM checks this one and may forward it with
    its signature replaced by `SIGNATURE_REMOVED_BY_GOOGLE`. The service never reads it.
  - `Authorization: Bearer <token>`: Cloud Run forwards it unchanged, and the service verifies it in
    full (exactly one such header). There is no fallback to the serverless header, and a token whose
    signature segment is missing or `SIGNATURE_REMOVED_BY_GOOGLE` is refused with 401.
- **Caller check (AG-7, `caller.py`):** RS256, signed by Google's current OAuth2 keys (fetched from
  `https://www.googleapis.com/oauth2/v1/certs`, cached for Google's `max-age`, bounded 60 s–24 h),
  `iss` `accounts.google.com`, unexpired, `aud == CST_GRADING_AUDIENCE`, and either
  `sub == CST_SESSION_INVOKER_ID` or `email == CST_SESSION_INVOKER` with `email_verified` true. Cloud Run
  IAM is the first gate; this is the second. After a failed certificate fetch the service waits 60 s
  before fetching again, serving the last good set meanwhile (within the 6 h grace) or refusing at
  once, so requests during an outage never queue behind the 5 s fetch timeout.
- **Score records (#40):** a `scored` report (or `safety_not_demonstrated` with an average) is saved
  as `students/{uid}/scores/{session_id}` by `cst_grading/score_store.py`. It holds the scenario,
  overall `{value, display}`, six `{id, level}`, a server-set `completed_at`, `provenance: null` and,
  for the crisis scenario only, `safety_result` (report contract v1 §7, POLICY DAT-2, REP-4, REP-5).
  The write is create-only, so a session id is saved at most once, and it runs in a transaction that
  reads `account_deletions/{uid}` first and saves nothing once a deletion has begun. Any failure
  fails the report (`score_record_saved` is never true without a record). A `narrative_only` report
  has no numbers, so today's live grading writes nothing. The Firestore client is made on the first
  write. `cst-grading`'s grant is create and get on `(default)` only (`infra/session-grading`, POLICY
  §10); it has no permission in `grading-records`.
- **Responses** (every error body is `{"detail": "<code>"}`, every response `Cache-Control: no-store`):

| Status | Body | When |
|---|---|---|
| 200 | the `cst.report` 2.x document, `failed` included | the bytes are a gradable #66 session |
| 400 | `invalid_request` | query string or malformed `Content-Length` |
| 401 | `unauthenticated` | missing, malformed, unsigned, expired, wrong issuer or wrong audience token |
| 403 | `caller_not_allowed` | a valid Google token for any other identity |
| 413 | `request_too_large` | body over 5 MiB, refused before reading when declared |
| 422 | `handoff_rejected` | #66 refuses the bytes (incomplete, conduct-ended, lost, malformed, version) |
| 503 | `caller_check_unavailable` | Google's signing certificates cannot be fetched (last good set is kept 6 h past expiry) |

Production wiring: `AgentPlatformGrader` with ADC, no `#36` validator injected (citation-only), no
`#37` crisis assessor (crisis sessions get a `failed` report) and no `#40` receipt.

**Settings.** `app_factory` refuses to start unless all are set: `CST_PROJECT_ID`,
`CST_AGENT_PLATFORM_LOCATION` (`us`), `CST_GRADER_MODEL` (the pinned model), `CST_GRADING_AUDIENCE`
(`https://….run.app`), `CST_SESSION_INVOKER_ID` (the session account's numeric unique id) and
`CST_SESSION_INVOKER` (the session account's email). The error names missing variables, never values.
`/ready` then reports `live_grading_enabled: true`.

**Image.** Build from the repository root:

```sh
docker build -f services/grading/Dockerfile .
```

The image copies only `cst_grading`, the session modules grading imports (`cst_session/__init__.py`,
`content_free_log.py`, `gcp_auth.py`, `handoff/`, `scenarios/__init__.py`, `scenarios/catalogue.py`,
`scenarios/configs/`), `scripts/ci/check_anchor_spec.py`, `scripts/ci/check_report_contract.py` and
`rubric/anchor-spec.v1.json`, installs dependencies from `uv.lock` without dev tools, and runs as uid
10001. `Dockerfile.dockerignore` allowlists the same paths. `tests/test_image_contents.py` rebuilds
that layout in a temporary folder, imports the app from it and grades a synthetic handoff, so a new
import outside the copied tree fails the suite.

## Import roots and offline commands

`services/grading/pyproject.toml` configures `pythonpath = [".", "../session", "../../scripts/ci"]`
for `pytest` and `mypy_path = ["../session", "../../scripts/ci"]` for `mypy`. The image keeps the same
layout under `/app` with the same `PYTHONPATH` (see "Live route" above).

Run from `services/grading/`:

```sh
uv sync --python 3.12
uv run pytest
uv run ruff check .
uv run mypy .
```

With your own login, `uv run python tools/live_check.py --project casestudy-tech-dev-2e03d0` runs G9,
the only check that calls the model. Run it before promoting grading code or a model change.

Run from the repository root for contract checks:

```sh
python scripts/ci/check_anchor_spec.py
python scripts/ci/check_report_contract.py
python -m unittest discover -s scripts/ci/tests -v
```

## Grounded feedback (#36)

Every generated strength and next step requires at least one citation to an existing turn,
with the exact speaker and an original, single-line transcript excerpt. Put quotations
and numbered turn references in the structured evidence. Use original prose for the
feedback text, including advice about future practice.
The shared #59 schema is unchanged; this grader requires citations even for future advice.

Missing or invalid citations (in feedback, criteria, support or harm evidence), quotations or
turn numbers in feedback prose, and explicit rejection by the contextual evidence validator
produce the `failed` report with reason `evidence_check`: no feedback, no score, no receipt
call, and the report's retry action (`new_practice`). A non-bool or failing validator, or an
instrument label in feedback, fails as `grading` with the same guarantees.

### Citation-only narrative (accepted gap)

The contextual evidence validator (`EvidenceValidator`, `ports.py`) is what confirms that each
cited turn actually supports its claim (implementation plan §3.5). The MVP configures none while
#47 is deferred. Owner decision, 2026-12-11, verbatim: **"Allow citation-only (Recommended)"**.

| Contextual verdict | Every quote and turn reference traces | Report |
|---|---|---|
| none configured (`CITATION_ONLY`) | yes | `narrative_only`: written feedback, no numbers, calibration never consulted |
| none configured | no | `failed` / `evidence_check` |
| rejected (`False`) | any | `failed` / `evidence_check` |
| affirmed (`True`) | yes | numbers only if the #47 exact-configuration approval also allows them |

The branch is `GradingApplication.grade` on `verdict == CITATION_ONLY` in
`cst_grading/application.py`. This is weaker than §3.5: literal traceability proves the quoted
words exist in the cited turn, not that the turn supports the strength or next step written
about it. The gap closes when a contextual validator is injected. `tests/test_citation_only.py`
pins all four rows.

Prose detectors live in `cst_grading/prose.py` and read a normalized copy only. Normalization
strips format characters, turns blank-rendering characters into spaces, decomposes, strips
marks, casefolds, applies NFKC and maps Latin lookalikes (Cyrillic, Greek, Armenian, Cherokee,
small capitals) to Latin. Feedback prose rules:
- **No turn reference by explicit number:** no digit in any script after a turn noun, no "in turn
  seven", no `#7`, `T7` or "the 47th turn". Ordinal wording ("your first response") is allowed.
- **No quotation mark,** and no apostrophe outside a contraction or a plural possessive.
- **No instrument name.** The check compares compact forms built from word edges, so "MI
  principles" passes. ENACT and EQUIP count only as capitalized acronyms or in a score context,
  because they are also English verbs.
- **No numerical result.** That means no score word or scoring verb paired with a number, fraction
  of five, level number, rubric level label used as a result, or rubric category with a colon and a
  value. Counts, scaling ranges and a bare "importance rating" are allowed.

A cited excerpt needs a whole word of two or more letters and must start and end on word edges.
An apostrophe or hyphen between letters is inside the word. Transcript text, quoted evidence and
returned feedback keep their original characters. Accepted residuals are listed in
`specs/036-grounding-validator/review.md`. Deterministic checks cannot establish
the originality of all prose; the prompt and contextual review retain that responsibility.
Prompt and scoring policy versions are `1.2.0` (1.1.0 was the #35 release); the `grader.v1.txt`
path remains stable within the major version. Earlier exact-configuration approvals do not
authorize this policy.

`tests/test_grounding.py` exercises rejected turn/speaker/excerpt references, missing evidence,
inline quote styles, contractions, literal Unicode preservation, instrument-name variants,
and rejection before calibration or score acknowledgement, using synthetic handoffs only.

## Pending release and integration gates

- **Contextual evidence validation:** Semantic attestation defaults unavailable and blocks
  numerical output; deterministic traceability alone never grants numerical authorization.
  Until it is injected, traceable feedback ships as a citation-only narrative (accepted gap above).
- **#47 (Calibration & frozen labels):** Numerical scoring is disabled unless the rubric is approved
  and an exact-configuration approval record is injected (`calibration.py`). Any change to model,
  prompt, rubric, scoring policy, scenario, or generation settings invalidates calibration.
- **#40 (Score storage):** `score_store.py` saves the record, with `provenance: null` (D-5) and no
  record for a crisis safety failure without an average (D-3), both owner-approved for the MVP on
  2026-12-13. `score_record_saved` is `true` only after the record is saved.
- **#68 (Live session integration):** `POST /v1/grade` is live behind the AG-7 caller check (below).
  The grading CI build and roll is a follow-up Issue.
- **#115 (Zero-retention terms):** Real student content remains blocked independently of calibration
  until written zero-retention terms are recorded.
