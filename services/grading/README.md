# Grading service

Separate, transient completed-transcript grading application (#35, DD-02). Consumes the #66
completed-session handoff contract, asks the pinned #65 Agent Platform grader for evidence and
provisional judgments, enforces the immutable #21 anchor rules in deterministic code, and
validates every emitted report against the #59 report contract.

**Status:** offline/synthetic development build only. Production defaults return `narrative_only`
feedback with no numerical scores and no persistence.

## Layout

| Path | What it is |
|---|---|
| `cst_grading/contracts.py` | Read-only boundary to `cst_session.handoff`, `cst_session.scenarios`, `rubric/anchor-spec.v1.json`, and `scripts/ci/check_report_contract.py` |
| `cst_grading/models.py` | Strict `extra="forbid"` provisional proposal and safety schemas, plus `strict_json` |
| `cst_grading/ports.py` | Protocols for provider (`Grader`), `#36` semantic attestation, `#37` crisis assessment, and `#40` score receipt (all unavailable by default) |
| `cst_grading/policy.py` | Pure deterministic citation traceability, category eligibility, harm caps, adjacent/unresolved conflict handling, crisis precedence, and RC-17 exact arithmetic |
| `cst_grading/calibration.py` | Exact-configuration `#47` key fingerprinting and default-empty approval registry |
| `cst_grading/provider.py` | Pinned `gemini-4-argon` (`us` multi-region `.rep.` host) REST adapter with closed request allowlist, streaming byte limit, deadline, and no failed-body reads |
| `cst_grading/prompts/grader.v1.txt` | Separately versioned grader prompt; never reuses persona prompts |
| `cst_grading/reporting.py` | `#59` report assembly/validation, future scores-only `#40` candidate projection, and compatibility comparison helpers |
| `cst_grading/application.py` | Byte-entry `GradingApplication.grade(body: bytes)` orchestration and closed failure translation |
| `cst_grading/privacy.py` | Rejects vendor debug logging env vars and silences HTTP/Google/gRPC client loggers |
| `cst_grading/content_free_log.py` | Byte-identical copy of `services/accounts/cst_accounts/content_free_log.py` (#63) |
| `cst_grading/main.py` | FastAPI `app_factory` with `GET /health` and `GET /ready` only; no grading route and native OTel disabled |

## Import roots and offline commands

`services/grading/pyproject.toml` configures `pythonpath = [".", "../session", "../../scripts/ci"]`
for `pytest` and `mypy_path = ["../session", "../../scripts/ci"]` for `mypy`. A deployment must not
copy `services/grading` alone without resolving shared contract packaging (deferred to `#68`).

Run from `services/grading/`:

```sh
uv sync --python 3.12
uv run pytest
uv run ruff check .
uv run mypy .
```

Run from the repository root for contract checks:

```sh
python scripts/ci/check_anchor_spec.py
python scripts/ci/check_report_contract.py
python -m unittest discover -s scripts/ci/tests -v
```

## Pending release and integration gates

- **#36 (Evidence validation):** Exact substring traceability in `policy.py` proves quote presence
  only; semantic attestation defaults unavailable and blocks numerical output.
- **#47 (Calibration & frozen labels):** Numerical scoring is disabled unless the rubric is approved
  and an exact-configuration approval record is injected (`calibration.py`). Any change to model,
  prompt, rubric, scoring policy, scenario, or generation settings invalidates calibration.
- **#40 (Score storage):** No storage client or D-5 comparison schema is implemented; `ScoreCandidate`
  requires an explicit `#40` receipt before `score_record_saved` can be `true`.
- **#68 (Live session integration):** Exposes no grading HTTP route or auth here; `#68` owns private
  authenticated session-to-grading transport and live admission.
- **#115 (Zero-retention terms):** Real student content remains blocked independently of calibration
  until written zero-retention terms are recorded.
