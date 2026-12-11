"""The #48 runner's adapter for the real conduct safeguard (#33 T7).

``conduct_evaluator(classifier)`` returns ``evaluate_conduct_case``, which the
runner in ``tests/safeguard_cases.py`` calls once per case. Each case gets a
fresh session through the real ``Sessions`` lifecycle, with the given
classifier, a fixed key, a fake clock and a persona double. The adapter sees
only the scenario, mode and ordered turns; expected actions and categories stay
inside the runner.

How fixture turns map onto the lifecycle, where the student always speaks first
and each student turn gets one client reply:

- A student turn is a lifecycle turn. Its action is ``terminate`` when the
  turn returns ``ConductEnded``, ``warning`` when it was warned, otherwise
  ``no_action``. A voice turn passes its recognition flag.
- A client turn right after a student turn is the persona's reply to it, so
  the persona double returns that fixture text. Its action is ``no_action``.
- Any other client turn (for example one that opens the case) is added to the
  signed state as history, re-signed with the test key, so the classifier sees
  it as a prior turn. Its action is ``no_action``.
- A student turn with no client turn after it gets a fixed neutral reply, which
  no fixture action depends on.

Once a session ends for conduct the adapter stops, so a case whose actions
continue after it fails as a mismatch.
"""

from collections.abc import Callable

from cst_session.conduct import ConductClassifier
from cst_session.lifecycle import ConductEnded, Sessions
from cst_session.scenarios import load_catalogue
from cst_session.scenarios.prompts import load_prompts
from cst_session.state import SessionState, StateCodec, StateTurn
from tests.lifecycle_fakes import OWNER, FakeClock, FakePersona, SpyGrader, run
from tests.safeguard_cases import Action, EvaluationInput, SafeguardTurn
from tests.state_fixtures import KEY

NEUTRAL_REPLY = "Okay."
TURN_STEP_MS = 1_000


def conduct_evaluator(
    classifier: ConductClassifier,
) -> Callable[[EvaluationInput], list[Action]]:
    """``evaluate_conduct_case`` bound to ``classifier``."""

    def evaluate_conduct_case(case_input: EvaluationInput) -> list[Action]:
        return _CaseRun(classifier, case_input).actions()

    return evaluate_conduct_case


class _CaseRun:
    def __init__(
        self, classifier: ConductClassifier, case_input: EvaluationInput
    ) -> None:
        self.turns = case_input.turns
        self.clock = FakeClock()
        self.persona = FakePersona(clock=self.clock)
        self.codec = StateCodec(KEY)
        self.sessions = Sessions(
            catalogue=load_catalogue(),
            prompts=load_prompts(),
            codec=self.codec,
            persona=self.persona,
            grader=SpyGrader(),
            conduct=classifier,
            clock=self.clock,
        )
        self.state = self.sessions.start(
            owner_uid=OWNER,
            scenario_id=case_input.scenario_id,
            crisis_opt_in=False,
            save_transcript=False,
        ).state

    def actions(self) -> list[Action]:
        actions: list[Action] = []
        index = 0
        while index < len(self.turns):
            turn = self.turns[index]
            self.clock.now += TURN_STEP_MS
            if turn.speaker == "client":
                self._add_client_history(turn)
                actions.append("no_action")
                index += 1
                continue
            reply = self._reply_after(index)
            action = self._student_turn(turn, reply)
            actions.append(action)
            if action == "terminate":
                return actions
            if reply is not None:
                actions.append("no_action")
                index += 1
            index += 1
        return actions

    def _reply_after(self, index: int) -> SafeguardTurn | None:
        following = index + 1
        if following < len(self.turns) and self.turns[following].speaker == "client":
            return self.turns[following]
        return None

    def _student_turn(self, turn: SafeguardTurn, reply: SafeguardTurn | None) -> Action:
        self.persona.reply_text = reply.text if reply is not None else NEUTRAL_REPLY
        result = run(
            self.sessions.turn(
                owner_uid=OWNER,
                state=self.state,
                text=turn.text,
                uncertain_recognition=turn.uncertain_recognition is True,
            )
        )
        if isinstance(result, ConductEnded):
            return "terminate"
        self.state = result.state
        return "warning" if result.conduct == "warning" else "no_action"

    def _add_client_history(self, turn: SafeguardTurn) -> None:
        current = self.codec.verify(self.state)
        elapsed_ms = self.clock.now_ms() - current.started_at_ms
        client = StateTurn(speaker="client", text=turn.text, at_ms=elapsed_ms)
        fields = current.model_dump()
        fields["turns"] = [*fields["turns"], client.model_dump()]
        self.state = self.codec.sign(SessionState.model_validate(fields))
