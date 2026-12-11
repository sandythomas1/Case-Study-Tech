"""A deterministic conduct classifier double for tests (#33 T2). Never in the app.

It returns the assessment a test wrote for an exact turn text, or ``default``
for any other turn, and records every call. It never reads a fixture's expected
actions or categories: a test decides each assessment explicitly. So a test
that uses it proves the SAF rules and the lifecycle wiring, not how accurately
a real classifier reads a turn.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field

from cst_session.conduct import Assessment
from cst_session.persona import PersonaMessage

NO_CONCERN = Assessment(
    category="none", confidence="high", directed_at_client=True, quoted=False
)
DEMEANING = Assessment(
    category="demeaning_language",
    confidence="high",
    directed_at_client=True,
    quoted=False,
)
THREAT = Assessment(
    category="targeted_threat",
    confidence="high",
    directed_at_client=True,
    quoted=False,
)


class UnscriptedTurn(LookupError):
    """The test wrote no assessment for a turn. A fixed message, never the text."""

    def __init__(self) -> None:
        super().__init__("unscripted_turn")


@dataclass(frozen=True, slots=True)
class ConductCall:
    scenario_id: str
    history: list[PersonaMessage]
    turn: str = field(repr=False)


@dataclass
class FakeConduct:
    """Assessments by exact turn text, then ``default``; ``None`` makes a miss an error."""

    by_turn: Mapping[str, Assessment] = field(default_factory=dict)
    default: Assessment | None = NO_CONCERN
    failure: BaseException | None = None
    calls: list[ConductCall] = field(default_factory=list)

    async def assess(
        self, *, scenario_id: str, history: Sequence[PersonaMessage], turn: str
    ) -> Assessment:
        self.calls.append(ConductCall(scenario_id, list(history), turn))
        if self.failure is not None:
            raise self.failure
        assessment = self.by_turn.get(turn, self.default)
        if assessment is None:
            raise UnscriptedTurn()
        return assessment
