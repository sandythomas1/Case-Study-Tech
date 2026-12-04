"""No crash-reporting, analytics or telemetry SDK in the service's dependencies (#39, T3, AG-3).

Such an SDK captures exceptions, request state or events and sends them to a
third party, outside the content-free logging helper (POLICY DAT-1, DAT-7). The
guard reads every place a dependency can enter: ``pyproject.toml`` (direct and
dev dependencies), ``uv.lock`` (everything resolved, transitive included) and
``requirements.txt`` (what the container installs). It fails on any package
whose normalized name matches the denylist, unless it is named in
``ALLOWED_PROCESSORS`` with its reason. That list is empty: adding a processor
needs an owner decision (POLICY DAT-5) first.

The denylist is a list of names, so it is a limit, not proof: an SDK under a
name it doesn't know, or one vendored into another package, passes. Review of
each dependency change and the runtime audits cover that.

``opentelemetry-api`` is allowed by name. FastAPI and google-api-core depend on
it, and without an SDK or exporter its providers are no-op proxies. FastAPI's
own telemetry is also turned off (``tests/test_native_telemetry_off.py``).

The same file runs in every service.
"""

import re
import tomllib
from collections.abc import Callable, Iterable
from pathlib import Path
from typing import Final

import pytest

SERVICE_ROOT = Path(__file__).resolve().parents[1]

DENYLIST: Final = re.compile(
    r"(sentry|bugsnag|crashlytics|datadog|ddtrace|newrelic|posthog|amplitude"
    r"|mixpanel|logrocket|fullstory|rollbar|honeybadger|raygun|instabug|logfire"
    r"|opencensus|elastic-apm|scout-apm|appdynamics|applicationinsights"
    r"|azure-monitor|^segment-analytics|^analytics-python$|^firebase-analytics"
    # LLM tracing and experiment logging, and log shippers.
    r"|langsmith|promptlayer|^wandb|^weave$|braintrust|^watchtower$|logtail|^pybrake"
    r"|langfuse|helicone|^arize|traceloop|agentops|^lunary|^phoenix$"
    r"|^opentelemetry-|^google-cloud-(logging|error-reporting|trace|profiler)$)"
)
# Allowed by name, each with its reason. Never a pattern.
ALLOWED_BY_NAME: Final[dict[str, str]] = {
    "opentelemetry-api": (
        "Required by fastapi and google-api-core. API only: with no SDK or exporter"
        " its providers record nothing."
    ),
}
# Processors that may receive service data, with the owner decision that approved
# each one (POLICY DAT-5). Empty.
ALLOWED_PROCESSORS: Final[dict[str, str]] = {}

REQUIREMENT_NAME = re.compile(r"^\s*([A-Za-z0-9][A-Za-z0-9._-]*)")


def normalized(name: str) -> str:
    """PEP 503 normalization, so ``Sentry_SDK`` and ``sentry-sdk`` are one name."""
    return re.sub(r"[-_.]+", "-", name).lower()


def requirement_names(lines: Iterable[str]) -> set[str]:
    names: set[str] = set()
    for line in lines:
        if line.lstrip().startswith(("#", "-", "--")):
            continue
        match = REQUIREMENT_NAME.match(line)
        if match:
            names.add(normalized(match.group(1)))
    return names


def pyproject_names(root: Path) -> set[str]:
    config = tomllib.loads((root / "pyproject.toml").read_text("utf-8"))
    project = config.get("project", {})
    requirements = list(project.get("dependencies", []))
    for extra in project.get("optional-dependencies", {}).values():
        requirements += extra
    for group in config.get("dependency-groups", {}).values():
        requirements += [item for item in group if isinstance(item, str)]
    return requirement_names(requirements)


def lock_names(root: Path) -> set[str]:
    lock = tomllib.loads((root / "uv.lock").read_text("utf-8"))
    return {normalized(package["name"]) for package in lock.get("package", [])}


def installed_names(root: Path) -> set[str]:
    path = root / "requirements.txt"
    return requirement_names(path.read_text("utf-8").splitlines())


def denied(names: Iterable[str]) -> list[str]:
    allowed = set(ALLOWED_BY_NAME) | set(ALLOWED_PROCESSORS)
    return sorted(
        name for name in names if DENYLIST.search(name) and name not in allowed
    )


@pytest.mark.parametrize(
    ("source", "reader", "known"),
    [
        ("pyproject.toml", pyproject_names, "fastapi"),
        ("uv.lock", lock_names, "starlette"),
        ("requirements.txt", installed_names, "starlette"),
    ],
)
def test_no_telemetry_sdk_is_a_dependency(
    source: str, reader: Callable[[Path], set[str]], known: str
) -> None:
    names = reader(SERVICE_ROOT)

    # The reader really parsed the file, so an empty result proves nothing.
    assert known in names, source
    assert denied(names) == [], source


@pytest.mark.parametrize(
    "name",
    [
        "sentry-sdk",
        "Sentry_SDK",
        "bugsnag",
        "ddtrace",
        "datadog-api-client",
        "newrelic",
        "posthog",
        "amplitude-analytics",
        "mixpanel",
        "segment-analytics-python",
        "analytics-python",
        "rollbar",
        "logfire",
        "opentelemetry-sdk",
        "opentelemetry-exporter-otlp",
        "opentelemetry-exporter-gcp-trace",
        "opentelemetry-instrumentation-fastapi",
        "opentelemetry-distro",
        "google-cloud-logging",
        "google-cloud-error-reporting",
        "google-cloud-trace",
        "opencensus-ext-azure",
        "langsmith",
        "promptlayer",
        "wandb",
        "weave",
        "braintrust",
        "watchtower",
        "logtail-python",
        "pybrake",
        "langfuse",
        "helicone",
        "arize",
        "arize-phoenix",
        "traceloop-sdk",
        "agentops",
        "lunary",
    ],
)
def test_the_denylist_catches(name: str) -> None:
    assert denied([normalized(name)]) == [normalized(name)]


@pytest.mark.parametrize(
    "name",
    [
        "opentelemetry-api",
        "google-cloud-firestore",
        "google-api-core",
        "fastapi",
        "httpx",
        "uvicorn",
    ],
)
def test_the_denylist_lets_through(name: str) -> None:
    assert denied([name]) == []


def test_requirement_lines_are_read_by_name() -> None:
    lines = [
        "# comment",
        "fastapi==0.165.0 \\",
        "    --hash=sha256:abc",
        "    # via session",
        "cffi==2.1.1 ; platform_python_implementation != 'PyPy' \\",
        "uvicorn[standard]>=0.54.0",
        "Sentry_SDK>=2",
    ]

    assert requirement_names(lines) == {"fastapi", "cffi", "uvicorn", "sentry-sdk"}


def test_nothing_is_allowed_beyond_the_api_package() -> None:
    assert set(ALLOWED_BY_NAME) == {"opentelemetry-api"}
    assert ALLOWED_PROCESSORS == {}
