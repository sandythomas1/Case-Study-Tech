"""Mutation check for the #120 deploy-hardening invariant tests (QA harness, stdlib only).

Each mutation reintroduces one weakening the invariants must catch, runs
scripts/ci/tests/test_deploy_hardening_invariants.py, and reports which tests failed. A mutation
that leaves every test green is a hole in the invariants, and this script exits 1.

Default: the mutations run on a temporary mirror of the files the tests read, so the working tree
is never touched. --in-place mutates the real files instead, restores each one byte for byte in a
`finally`, and checks its sha256 afterwards (exit 2 if any file differs).

Usage, from the repository root:
    python specs/120-deploy-hardening/e2e/mutation_check.py [--in-place] [--only NAME ...]
No network, no credentials, no cloud call.
"""

from __future__ import annotations

import argparse
import hashlib
import re
import shutil
import subprocess
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
TEST = Path("scripts/ci/tests/test_deploy_hardening_invariants.py")
DIGEST = "d348349087e79cfc52b4a3eda389c62ff9cee8f71f01cafb9e0f4e3e7eb70c14"


@dataclass(frozen=True)
class Mutation:
    name: str
    path: Path
    old: str
    new: str
    says: str


MUTATIONS = [
    Mutation(
        "apigateway_admin",
        Path("infra/ci-deploy/main.tf"),
        "role    = google_project_iam_custom_role.gateway.name",
        'role    = "roles/apigateway.admin"',
        'cst-deploy bound to roles/apigateway.admin again',
    ),
    Mutation(
        "set_iam_policy",
        Path("infra/ci-deploy/main.tf"),
        '    "run.services.update",\n',
        '    "run.services.update",\n    "run.services.setIamPolicy",\n',
        "cstDeploy gains run.services.setIamPolicy",
    ),
    Mutation(
        "drop_use_default",
        Path("infra/session-grading/main.tf"),
        "  # The same project policy as grading (#120 R2).\n  binary_authorization {\n    use_default = true\n  }\n",
        "",
        "session service loses binary_authorization { use_default = true }",
    ),
    Mutation(
        "digest_drift",
        Path("services/session/Dockerfile"),
        f"FROM python:3.12-slim@sha256:{DIGEST}",
        f"FROM python:3.12-slim@sha256:{DIGEST[:-1]}d",
        "session Dockerfile pins a different python:3.12-slim digest",
    ),
]

# Extra probes (--probes): more weakenings, some of which the invariants are not designed to catch.
# They report CAUGHT or SURVIVED and never change the exit code; QA records them as coverage notes.
PROBES = [
    Mutation(
        "allow_whole_project",
        Path("infra/accounts/main.tf"),
        '    name_pattern = "us-central1-docker.pkg.dev/casestudy-tech-dev-2e03d0/practice/**"\n',
        '    name_pattern = "us-central1-docker.pkg.dev/casestudy-tech-dev-2e03d0/**"\n',
        "allow-list widened to the whole project",
    ),
    Mutation(
        "dry_run",
        Path("infra/accounts/main.tf"),
        '"ENFORCED_BLOCK_AND_AUDIT_LOG"',
        '"DRYRUN_AUDIT_LOG_ONLY"',
        "policy switched to dry run",
    ),
    Mutation(
        "use_default_false",
        Path("infra/session-grading/main.tf"),
        "  # The same project policy as grading (#120 R2).\n  binary_authorization {\n    use_default = true\n",
        "  # The same project policy as grading (#120 R2).\n  binary_authorization {\n    use_default = false\n",
        "session use_default = false",
    ),
    Mutation(
        "ignore_binauthz",
        Path("infra/accounts/main.tf"),
        "lifecycle { ignore_changes = [template[0].containers[0].image, client, client_version] }",
        "lifecycle { ignore_changes = [template[0].containers[0].image, client, client_version, binary_authorization] }",
        "accounts ignores binary_authorization drift",
    ),
    Mutation(
        "mutable_accounts_tags",
        Path("infra/accounts/main.tf"),
        "    immutable_tags = true",
        "    immutable_tags = false",
        "accounts tags mutable again",
    ),
    Mutation(
        "accounts_unpinned",
        Path("services/accounts/Dockerfile"),
        f"FROM python:3.12-slim@sha256:{DIGEST}",
        "FROM python:3.12-slim",
        "accounts Dockerfile unpinned",
    ),
    Mutation(
        "invoker_not_enforced",
        Path("infra/org-policy/main.tf"),
        'enforce = "TRUE"',
        'enforce = "FALSE"',
        "requireInvokerIam not enforced",
    ),
    Mutation(
        "uv_unhashed",
        Path("services/grading/Dockerfile"),
        " && pip install --no-cache-dir --require-hashes --only-binary=:all: --no-deps -r /tmp/uv-requirements.txt \\\n",
        " && pip install --no-cache-dir uv==0.12.5 \\\n",
        "grading installs uv without hashes",
    ),
    Mutation(
        "project_wide_act_as",
        Path("infra/ci-deploy/main.tf"),
        'resource "google_service_account_iam_member" "act_as" {',
        'resource "google_project_iam_member" "act_as_everywhere" {\n'
        '  project = var.project_id\n  role    = "roles/iam.serviceAccountUser"\n'
        "  member  = google_service_account.deploy.member\n}\n"
        'resource "google_service_account_iam_member" "act_as" {',
        "cst-deploy gets serviceAccountUser project-wide (R4)",
    ),
    Mutation(
        "repo_admin",
        Path("infra/ci-deploy/main.tf"),
        '  repository = "practice"\n  role       = "roles/artifactregistry.writer"',
        '  repository = "practice"\n  role       = "roles/artifactregistry.repoAdmin"',
        "cst-deploy repoAdmin on practice (could flip immutable tags)",
    ),
    Mutation(
        "global_policy_on",
        Path("infra/accounts/main.tf"),
        'global_policy_evaluation_mode = "DISABLE"',
        'global_policy_evaluation_mode = "ENABLE"',
        "Google global system policy turned on",
    ),
]


def _sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _mirror(into: Path) -> None:
    """Copy only what the invariant tests read: every infra *.tf, the Dockerfiles, deploy.yml, the test."""
    wanted = [p for p in (REPO / "infra").rglob("*.tf") if not {".terraform", "node_modules"} & set(p.parts)]
    wanted += [REPO / "services" / name / "Dockerfile" for name in ("accounts", "session", "grading")]
    wanted += [REPO / ".github" / "workflows" / "deploy.yml", REPO / TEST]
    for source in wanted:
        target = into / source.relative_to(REPO)
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, target)


def _run_invariants(root: Path) -> tuple[int, list[str], str]:
    done = subprocess.run(
        [sys.executable, "-m", "unittest", "-v", "test_deploy_hardening_invariants"],
        cwd=root / TEST.parent,
        capture_output=True,
        text=True,
        timeout=120,
        check=False,
    )
    failed = sorted(set(re.findall(r"^(?:FAIL|ERROR): (\w+)", done.stderr, re.M)))
    summary = next((line for line in reversed(done.stderr.splitlines()) if line.startswith(("OK", "FAILED"))), "")
    ran = next((line for line in done.stderr.splitlines() if line.startswith("Ran ")), "")
    return done.returncode, failed, f"{ran} -> {summary}".strip()


def _apply(root: Path, mutation: Mutation) -> None:
    path = root / mutation.path
    text = path.read_bytes().decode("utf-8")
    if text.count(mutation.old) != 1:
        raise SystemExit(f"{mutation.name}: anchor not found exactly once in {mutation.path}")
    path.write_bytes(text.replace(mutation.old, mutation.new).encode("utf-8"))


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--in-place", action="store_true")
    parser.add_argument("--only", nargs="*")
    parser.add_argument("--probes", action="store_true", help="run the extra probes instead")
    args = parser.parse_args()
    pool = PROBES if args.probes else MUTATIONS
    chosen = [m for m in pool if not args.only or m.name in args.only]

    with tempfile.TemporaryDirectory(prefix="cst120-mut-") as tmp:
        root = REPO if args.in_place else Path(tmp)
        if not args.in_place:
            _mirror(root)
        code, failed, summary = _run_invariants(root)
        print(f"baseline  exit={code}  {summary}")
        if code != 0:
            print("baseline is not green; mutation results would mean nothing")
            return 1
        survived = 0
        drifted = []
        for mutation in chosen:
            path = root / mutation.path
            original, before = path.read_bytes(), _sha(path)
            try:
                _apply(root, mutation)
                code, failed, summary = _run_invariants(root)
            finally:
                path.write_bytes(original)
            if _sha(path) != before:
                drifted.append(str(mutation.path))
            verdict = "CAUGHT" if code != 0 and failed else "SURVIVED"
            survived += verdict == "SURVIVED"
            print(f"mutation  {mutation.name}: {mutation.says}")
            print(f"  {verdict}  exit={code}  {summary}")
            for test in failed:
                print(f"    failed: {test}")
            print(f"  restored {mutation.path}: sha256 {'unchanged' if _sha(path) == before else 'CHANGED'}")
        code, _, summary = _run_invariants(root)
        print(f"after     exit={code}  {summary}")
    if drifted:
        return 2
    if code != 0:
        return 1
    return 1 if survived and not args.probes else 0


if __name__ == "__main__":
    sys.exit(main())
