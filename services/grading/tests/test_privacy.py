"""Privacy, canary leak-prevention and logging-boundary tests (DAT-1, DAT-7, T6)."""

import ast
import asyncio
import json
import logging
from pathlib import Path

import httpx
import pytest

from cst_grading.application import GradingApplication
from cst_grading.contracts import ConfigurationError, accept_handoff, load_anchors
from cst_grading.ports import GradingFailure
from cst_grading.privacy import configure_logging
from cst_grading.provider import AgentPlatformGrader
from tests.fakes import handoff

SERVICE_ROOT = Path(__file__).resolve().parents[1]
ALLOWED_LOGGING = {
    "cst_grading/privacy.py": (
        "Rejects vendor debug env vars and silences httpx/google/grpc loggers."
    )
}


def test_only_privacy_module_imports_logging_and_no_std_streams_outside_helper() -> None:
    violations: list[str] = []
    for path in sorted(SERVICE_ROOT.glob("cst_grading/**/*.py")):
        if "__pycache__" in path.parts:
            continue
        rel = path.relative_to(SERVICE_ROOT).as_posix()
        helper = rel == "cst_grading/content_free_log.py"
        tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                mods = [a.name for a in node.names]
                if rel not in ALLOWED_LOGGING and any(
                    m == "logging" or m.startswith(("logging.", "traceback", "warnings"))
                    for m in mods
                ):
                    violations.append(f"{rel}:{node.lineno}")
            elif isinstance(node, ast.ImportFrom) and node.module:
                if rel not in ALLOWED_LOGGING and (
                    node.module == "logging"
                    or node.module.startswith(("logging.", "traceback", "warnings"))
                ):
                    violations.append(f"{rel}:{node.lineno}")
                if node.module == "sys" and not helper:
                    names = {a.name for a in node.names}
                    if names & {"stdout", "stderr", "__stdout__", "__stderr__"}:
                        violations.append(f"{rel}:{node.lineno}")
            elif (
                isinstance(node, ast.Attribute)
                and not helper
                and isinstance(node.value, ast.Name)
                and node.value.id == "sys"
                and node.attr in {"stdout", "stderr", "__stdout__", "__stderr__"}
            ):
                violations.append(f"{rel}:{node.lineno}")
    assert violations == []


@pytest.mark.parametrize(
    "env_key",
    ["GOOGLE_SDK_PYTHON_LOGGING_SCOPE", "GRPC_TRACE", "GRPC_VERBOSITY"],
)
def test_vendor_debug_logging_env_vars_fail_configuration(env_key: str) -> None:
    with pytest.raises(ConfigurationError):
        configure_logging({env_key: "ALL"})


def test_canaries_never_reach_stdout_stderr_logs_reports_or_repr(
    capsys: pytest.CaptureFixture[str], caplog: pytest.LogCaptureFixture
) -> None:
    turn_canary = "CANARY-TRANSCRIPT-LINE-881"
    uid_canary = "canaryOwnerUid999"
    token_canary = "canary-bearer-secret-777"
    prompt_canary = "CANARY-PROMPT-TEXT-555"
    body_canary = "CANARY-PROVIDER-BODY-444"

    raw_doc = json.loads(handoff("routine_intake").decode("utf-8"))
    raw_doc["owner_uid"] = uid_canary
    raw_doc["turns"][0]["text"] = f"Hello, {turn_canary}"
    raw_bytes = json.dumps(raw_doc).encode("utf-8")

    class CanaryTokens:
        def token(self) -> str:
            return token_canary

    def fail_handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(500, content=body_canary.encode("utf-8"))

    caplog.set_level(logging.DEBUG)
    grader = AgentPlatformGrader(
        project="synthetic-project",
        tokens=CanaryTokens(),
        transport=httpx.MockTransport(fail_handler),
    )

    async def run_fail() -> dict:
        try:
            app = GradingApplication(grader=grader)
            app._prompt = prompt_canary.encode("utf-8")
            return await app.grade(raw_bytes)
        finally:
            await grader.aclose()

    report = asyncio.run(run_fail())
    assert report["state"] == "failed"

    # Also prove direct provider failure raises GradingFailure without leaking body or token.
    async def run_direct() -> None:
        client = AgentPlatformGrader(
            project="synthetic-project",
            tokens=CanaryTokens(),
            transport=httpx.MockTransport(fail_handler),
        )
        try:
            await client.propose(
                session=accept_handoff(raw_bytes),
                anchors=load_anchors(),
                prompt=prompt_canary.encode("utf-8"),
            )
        finally:
            await client.aclose()

    with pytest.raises(GradingFailure) as exc:
        asyncio.run(run_direct())

    captured = capsys.readouterr()
    surfaces = "\n".join(
        [
            captured.out,
            captured.err,
            caplog.text,
            json.dumps(report),
            repr(grader),
            str(exc.value),
        ]
    )
    for canary in (turn_canary, uid_canary, token_canary, prompt_canary, body_canary):
        assert canary not in surfaces
