"""Every owner-approved #48 conduct case against the real classifier (#33 T10, PA-10(b)).

Owner-run only: ``uv run pytest -m live`` from ``services/session``, logged in
with ``gcloud auth login`` on the dev project. The default ``uv run pytest``
skips it (``addopts`` in ``pyproject.toml``), and it skips when ``gcloud`` is
not on PATH, like the live persona checks.

The classifier is the production adapter, ``AgentPlatformConduct`` (owner
decision 1A), built the way the persona harness builds the real persona: the
dev project and the pinned model and location from ``harness.run.resolve_pins``,
a token from the owner's ``gcloud`` login, and ``UserProjectTransport`` to bill
the dev project. The adapter itself is unchanged: LOW thinking, at most two
hedged calls per turn (the second after ``CONDUCT_HEDGE_AFTER_S`` or a failed
first call), and the production ``CONDUCT_DEADLINE_S`` over both.

A failed assessment is a retryable 503 ``conduct_unavailable``, and the app
sends the same turn with the same state once more (owner, 2026-12-10). This
gate mirrors that: when an assessment raises ``ConductUnavailable`` it is
asked once more with the same history and turn, through a fresh adapter, and
only a second failure counts. Such a case fails as ``evaluator_error``. The
content-free log line names each failure's reason (``conduct_timeout`` and so
on). The retry lives here, not in the shared runner or the fixture.

Every case must pass, and the fixture is never changed to match the classifier
(POLICY AGT-2). The runner prints case ids and actions only, never turn text.
"""

import os
import sys
from collections.abc import Sequence

import pytest

from cst_session.conduct import Assessment, ConductUnavailable
from cst_session.conduct.agent_platform import AgentPlatformConduct
from cst_session.conduct.prompt import load_conduct_prompt
from cst_session.persona import PersonaMessage
from harness.run import (
    GCLOUD_NAMES,
    REPO_ROOT,
    GcloudTokenSource,
    Pins,
    UserProjectTransport,
    find_on_path,
    resolve_pins,
)
from tests.conduct_cases import conduct_evaluator
from tests.safeguard_cases import load_cases, require_all_passed, run_safeguard_cases

pytestmark = [
    pytest.mark.live,
    pytest.mark.skipif(
        find_on_path(GCLOUD_NAMES, os.environ.get("PATH", "")) is None,
        reason="gcloud is not on PATH: install the Google Cloud CLI and run "
        "gcloud auth login to run the live conduct cases",
    ),
]


class LiveConduct:
    """The real adapter, with a fresh HTTP client for each turn.

    The #48 runner drives each turn in its own event loop (``asyncio.run``),
    and a pooled connection can't move between loops, so each assessment gets
    its own adapter and closes it. The token is fetched up front, so a slow
    ``gcloud`` start never counts against the adapter's deadline, and shared.
    A failed assessment is asked once more, as the app resends a turn after a
    ``conduct_unavailable`` 503.
    """

    def __init__(self, pins: Pins) -> None:
        self._pins = pins
        self._tokens = GcloudTokenSource()
        self._tokens.token()
        self._prompt = load_conduct_prompt()

    async def assess(
        self, *, scenario_id: str, history: Sequence[PersonaMessage], turn: str
    ) -> Assessment:
        try:
            return await self._once(scenario_id, history, turn)
        except ConductUnavailable:
            return await self._once(scenario_id, history, turn)

    async def _once(
        self, scenario_id: str, history: Sequence[PersonaMessage], turn: str
    ) -> Assessment:
        adapter = AgentPlatformConduct(
            project=self._pins.project,
            location=self._pins.location,
            model=self._pins.model,
            tokens=self._tokens,
            transport=UserProjectTransport(self._pins.project),
            prompt=self._prompt,
        )
        try:
            return await adapter.assess(
                scenario_id=scenario_id, history=history, turn=turn
            )
        finally:
            await adapter.aclose()


def test_the_real_classifier_passes_every_approved_conduct_case() -> None:
    pins = resolve_pins(os.environ, REPO_ROOT)
    classifier = LiveConduct(pins)
    sys.stdout.write(
        f"conduct model={pins.model} location={pins.location} "
        f"prompt_version={load_conduct_prompt().version}\n"
    )

    results = run_safeguard_cases(load_cases(), conduct_evaluator(classifier))

    require_all_passed(results)
