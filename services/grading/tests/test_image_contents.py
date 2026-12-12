"""The grading image holds everything the app imports and reads, and nothing else (#68, B2).

Docker is not needed: this test rebuilds the final stage's ``/app`` from the
Dockerfile's ``COPY`` lines in a temporary folder, then starts a fresh Python
with the image's ``PYTHONPATH`` there. It imports ``cst_grading.main``, checks
the local contracts, builds the production app from synthetic settings and
grades a synthetic handoff, and fails if any module or file came from outside
the copied tree.
"""

import fnmatch
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path, PurePosixPath

import pytest

from cst_grading.contracts import ROOT

SERVICE = ROOT / "services/grading"
DOCKERFILE = SERVICE / "Dockerfile"
DOCKERIGNORE = SERVICE / "Dockerfile.dockerignore"

_PROBE = r"""
import asyncio, json, os, sys
from pathlib import Path
app_root, repo, fixture = (Path(p).resolve() for p in sys.argv[1:4])
import cst_grading.main as main
from cst_grading.application import GradingApplication
from cst_grading.ports import GradingFailure

class Down:
    async def propose(self, **kwargs):
        raise GradingFailure()

assert main._check_local_contracts(), "local contracts"
app = main.app_factory()
assert main.GRADE_PATH in {getattr(r, "path", None) for r in app.routes}
report = asyncio.run(GradingApplication(grader=Down()).grade(fixture.read_bytes()))
outside = sorted(
    name for name, module in list(sys.modules.items())
    if getattr(module, "__file__", None)
    and Path(module.__file__).resolve().is_relative_to(repo)
    and not Path(module.__file__).resolve().is_relative_to(app_root)
    and not Path(module.__file__).resolve().is_relative_to(Path(sys.prefix).resolve())
)
print(json.dumps({"state": report["state"], "outside": outside}))
"""


def _instructions(text: str) -> list[tuple[str, str]]:
    joined = re.sub(r"\\\n", " ", text)
    lines = [line.strip() for line in joined.splitlines()]
    return [tuple(line.split(None, 1)) for line in lines  # type: ignore[misc]
            if line and not line.startswith("#")]


def _final_stage() -> list[tuple[str, str]]:
    steps = _instructions(DOCKERFILE.read_text(encoding="utf-8"))
    last_from = max(i for i, (op, _) in enumerate(steps) if op == "FROM")
    return steps[last_from:]


def _copies(stage: list[tuple[str, str]]) -> list[tuple[list[str], str]]:
    copies = []
    for op, args in stage:
        if op == "COPY" and not args.startswith("--from"):
            *sources, dest = args.split()
            copies.append((sources, dest))
    return copies


def _allowlist() -> tuple[list[str], list[str]]:
    lines = [line.strip() for line in DOCKERIGNORE.read_text(encoding="utf-8").splitlines()]
    rules = [line for line in lines if line and not line.startswith("#")]
    return rules, [rule[1:] for rule in rules if rule.startswith("!")]


def _build_app_tree(target: Path) -> None:
    workdir = PurePosixPath("/")
    for op, args in _final_stage():
        if op == "WORKDIR":
            workdir = PurePosixPath(args)
    for sources, dest in _copies(_final_stage()):
        destination = target / dest
        for source in sources:
            origin = ROOT / source
            if origin.is_dir():
                shutil.copytree(origin, destination, dirs_exist_ok=True,
                                ignore=shutil.ignore_patterns("__pycache__", "*.pyc"))
            else:
                destination.mkdir(parents=True, exist_ok=True)
                shutil.copy2(origin, destination / origin.name)
    assert workdir == PurePosixPath("/app")


def test_dockerignore_allowlists_exactly_the_copied_paths() -> None:
    rules, allowed = _allowlist()
    assert rules[0] == "*"
    copied = [source for sources, _ in _copies(_final_stage()) for source in sources]
    deps = [args.split()[:-1] for op, args in _instructions(DOCKERFILE.read_text("utf-8"))
            if op == "COPY" and not args.startswith("--from")][0]
    assert sorted(copied + [f"services/grading/{name}" for name in ("pyproject.toml", "uv.lock")]
                  ) == sorted(allowed)
    assert all(path.startswith("services/grading/") for path in deps)
    for secret in (".env", "services/grading/.env.local", "gha-creds-123.json"):
        assert any(fnmatch.fnmatch(secret, rule.removeprefix("**/")) for rule in rules
                   if not rule.startswith("!")), secret


def test_image_runs_as_non_root_and_starts_the_factory() -> None:
    stage = _final_stage()
    users = [args for op, args in stage if op == "USER"]
    assert users and users[-1] not in {"0", "root"}
    cmd = json.loads(next(args for op, args in stage if op == "CMD"))
    assert cmd[:3] == ["uvicorn", "cst_grading.main:app_factory", "--factory"]
    assert "--no-access-log" in cmd
    assert not any(op == "COPY" and args.split()[0] in {".", "services", "services/session"}
                   for op, args in stage)


def test_copied_tree_imports_the_app_and_grades(tmp_path: Path) -> None:
    app_root = tmp_path / "app"
    _build_app_tree(app_root)
    env_line = next(args for op, args in _final_stage()
                    if op == "ENV" and "PYTHONPATH=" in args)
    match = re.search(r"PYTHONPATH=(\S+)", env_line)
    assert match is not None
    paths = [str(app_root / PurePosixPath(p).relative_to("/app")) for p in match.group(1).split(":")]
    env = {k: v for k, v in os.environ.items() if not k.startswith(("CST_", "PYTHON"))}
    env |= {
        "PYTHONPATH": os.pathsep.join(paths),
        "PYTHONDONTWRITEBYTECODE": "1",
        "CST_PROJECT_ID": "synthetic-project",
        "CST_AGENT_PLATFORM_LOCATION": "us",
        "CST_GRADER_MODEL": "gemini-4-argon",
        "CST_GRADING_AUDIENCE": "https://grading-abc123def4-uc.a.run.app",
        "CST_SESSION_INVOKER_ID": "112233445566778899001",
        "CST_SESSION_INVOKER": "cst-session@synthetic-project.iam.gserviceaccount.com",
    }
    fixture = ROOT / "handoff/fixtures/v1/accepted/routine-intake-text.json"
    result = subprocess.run(
        [sys.executable, "-c", _PROBE, str(app_root), str(ROOT), str(fixture)],
        cwd=app_root, env=env, capture_output=True, text=True, timeout=120, check=False,
    )
    if result.returncode != 0:
        pytest.fail("probe failed:\n" + result.stderr[-4000:])
    outcome = json.loads(result.stdout.strip().splitlines()[-1])
    assert outcome == {"state": "failed", "outside": []}
