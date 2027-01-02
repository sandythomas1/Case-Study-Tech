"""Start, turn and end for a stateless practice session (FR-2, FR-4 to FR-7, AD-1).

The conversation lives only in the signed state the app holds between calls
(``state.py``). Each call verifies it in a fixed order: the MAC and strict
parse, then the owner, then the scenario and its version, then the time on the
server clock. New states are built only from a verified state plus fields the
server computes, so client data never skips validation.

Time rules (SES-5): with ``L`` the scenario's limit, a turn is refused once
``elapsed >= L``, checked before the persona call and again when the reply
arrives, so every signed turn starts before the limit. End is accepted until
``L + END_GRACE_MS``. Turn times never decrease, so clock skew between
instances cannot produce a state the handoff would refuse.

Conduct safeguards (#33, POLICY SAF-1 to SAF-3, ARCHITECTURE flow 3): each
student turn is assessed through ``ConductClassifier`` after the state is
verified, and ``conduct.decide`` picks the action before any persona reply is
used. A warning is signed into the state on the turn that drew it. A conduct
ending returns ``ConductEnded``: no persona reply, no grading call and no new
state. A failed assessment fails closed with ``ConductUnavailable``: no reply
and no state. Nothing is signed, so the same turn may be sent again with the
same state.

On a text turn the persona is called only once the assessment clears. On a
spoken turn both calls start together, to save time (owner decision 2027-01-01,
#178, #287). The assessment still decides: until it clears, the persona's reply
or failure is neither used nor logged, and if it doesn't clear, the call is
stopped and its result dropped unread.

Live grading (#68, ARCHITECTURE AD-2, AD-3) is on when a ``GradingRecords``
port is injected. Each session then gets one content-free grading record:

- End claims it after the handoff is validated and before the grader is
  called. An existing record ends the session ``already_ended`` with no
  grading; a claim that fails ends it ``grading_failed`` (fail closed). So a
  session is graded at most once, and never after a conduct ending, even from
  a replayed signed state (owner decision 2A on #33).
- A conduct ending creates the same record, with one retry inside the turn's
  budget, before ``ConductEnded`` returns. It never blocks or changes that
  answer (SAF-1): if both tries fail, the failure is logged (an accepted risk,
  POLICY section 10). A record that already exists means an end claimed it
  first (R9), which is logged as ``conduct_after_end``.
- The record expires one hour after the latest moment the session could still
  end, counted from the verified ``started_at_ms``, never the writer's clock.

Without the port, end keeps the interim behaviour (R10): no record, and every
ending is unscored with ``grading_unavailable``.

Errors carry fixed codes only. Logs go through ``content_free_log`` and never
carry a UID, turn text, prompt or token. ``session_id`` is logged only once
the MAC has passed.
"""

import asyncio
import time
import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Final, Literal, NoReturn, Protocol

from cst_session.conduct import (
    Assessment,
    ConductAction,
    ConductClassifier,
    ConductUnavailable,
    decide,
)
from cst_session.content_free_log import log_error, log_event
from cst_session.grading import (
    RECORD_RETENTION_MS,
    RECORD_RPC_TIMEOUT_S,
    GraderPort,
    GradingFailure,
    GradingRecords,
    GradingUnavailable,
)
from cst_session.handoff import HandoffRejected, validate_handoff
from cst_session.handoff.contract import CRISIS_SCENARIO, CompletedSession
from cst_session.persona import (
    PersonaFailure,
    PersonaMessage,
    PersonaPort,
    PersonaUnavailable,
    valid_turn_text,
)
from cst_session.scenarios import Catalogue, Scenario, ScenarioUnavailable
from cst_session.scenarios.prompts import Prompts
from cst_session.state import (
    MAX_STATE_TURNS,
    Rejection,
    SessionState,
    StateCodec,
    StateRejected,
    StateTooLarge,
    StateTurn,
)

END_GRACE_MS = 60_000
FUTURE_START_TOLERANCE_MS = 5_000
# One grading-record write may take this long: a little above the RPC's own
# deadline, so the RPC gives up first and a timed-out write does not land
# unseen. At a conduct ending there are two tries, inside the 12 s the persona
# would have had, so SAF-1 is never delayed past the turn deadline.
RECORD_ATTEMPT_S: Final = RECORD_RPC_TIMEOUT_S + 0.5
CONDUCT_RECORD_ATTEMPTS: Final = 2

EndReason = Literal[
    "grading_unavailable",
    "empty_session",
    "not_gradable",
    "already_ended",
    "grading_failed",
]
EndedBy = Literal["student", "time_limit"]


class Clock(Protocol):
    def now_ms(self) -> int:
        """Milliseconds since the Unix epoch on the server."""
        ...


class SystemClock:
    def now_ms(self) -> int:
        return time.time_ns() // 1_000_000


class StartRefused(Exception):
    """A session cannot start. The message is the fixed client ``code``."""

    def __init__(
        self, code: Literal["scenario_unavailable", "opt_in_required"]
    ) -> None:
        self.code = code
        super().__init__(code)


class InvalidTurn(Exception):
    """The student's text is not a valid turn. The message is a fixed code."""

    def __init__(self) -> None:
        self.code = "invalid_turn"
        super().__init__(self.code)


@dataclass(frozen=True, slots=True)
class Started:
    session_id: str
    state: str
    time_limit_ms: int
    remaining_ms: int


@dataclass(frozen=True, slots=True)
class Turned:
    reply: str
    state: str
    remaining_ms: int
    conduct: Literal["none", "warning"] = "none"
    # How long each model call took, for the logs only (#289). On a spoken turn
    # the two overlap, so the turn waited for the slower one.
    conduct_ms: int = field(kw_only=True)
    persona_ms: int = field(kw_only=True)


@dataclass(frozen=True, slots=True)
class ConductEnded:
    """The turn ended the session for conduct (SAF-1, SAF-2).

    It carries no reply and no state, so the attempt can neither continue nor
    be graded from this turn, and no score is ever produced.
    """

    outcome: Literal["unscored"] = "unscored"


@dataclass(frozen=True, slots=True)
class Ended:
    """The session ended with no report. ``reason`` is a fixed code."""

    reason: EndReason
    ended_by: EndedBy
    outcome: Literal["unscored"] = "unscored"


@dataclass(frozen=True, slots=True)
class Reported:
    """The session was graded. ``report`` is the grader's document, passed on unread.

    It may quote the student's turns, so it is kept out of ``repr``.
    """

    ended_by: EndedBy
    report: Mapping[str, object] = field(repr=False)
    outcome: Literal["report"] = "report"


@dataclass(frozen=True, slots=True)
class Checked:
    """A verified state that has room for another turn."""

    scenario_id: str
    remaining_ms: int


@dataclass(frozen=True, slots=True)
class _Verified:
    state: SessionState
    scenario: Scenario
    limit_ms: int
    elapsed_ms: int


@dataclass(frozen=True, slots=True)
class _PersonaOutcome:
    """A finished persona call: its reply, or no text and the failure if known."""

    text: str | None = field(repr=False)
    failure: PersonaUnavailable | None
    latency_ms: int


class Sessions:
    """The session use cases. Every collaborator is injected."""

    __slots__ = (
        "_catalogue",
        "_clock",
        "_codec",
        "_conduct",
        "_grader",
        "_persona",
        "_prompts",
        "_records",
    )

    def __init__(
        self,
        *,
        catalogue: Catalogue,
        prompts: Prompts,
        codec: StateCodec,
        persona: PersonaPort,
        grader: GraderPort,
        conduct: ConductClassifier,
        clock: Clock,
        records: GradingRecords | None = None,
    ) -> None:
        """``records`` set means live grading is configured (R10)."""
        self._catalogue = catalogue
        self._prompts = prompts
        self._codec = codec
        self._persona = persona
        self._grader = grader
        self._conduct = conduct
        self._clock = clock
        self._records = records

    @property
    def live_grading(self) -> bool:
        """Whether end claims a grading record and grades (R10)."""
        return self._records is not None

    @property
    def catalogue(self) -> Catalogue:
        """The catalogue session start checks, so the library lists the same scenarios."""
        return self._catalogue

    def start(
        self,
        *,
        owner_uid: str,
        scenario_id: str,
        crisis_opt_in: bool,
        save_transcript: bool,
    ) -> Started:
        """Start a session. The student speaks first, so no model is called (L2-4)."""
        try:
            scenario = self._catalogue.startable(scenario_id)
        except ScenarioUnavailable:
            raise StartRefused("scenario_unavailable") from None
        opted_in = crisis_opt_in is True
        if scenario.requires_opt_in and not opted_in:
            raise StartRefused("opt_in_required")
        state = SessionState(
            session_id=str(uuid.uuid4()),
            owner_uid=owner_uid,
            scenario_id=scenario.id,  # type: ignore[arg-type]
            scenario_version=scenario.version,
            started_at_ms=self._clock.now_ms(),
            modality="text",
            crisis_opt_in=scenario.requires_opt_in and opted_in,
            save_transcript=save_transcript,
            conduct_warnings=0,
            turns=[],
        )
        token = self._codec.sign(state)
        log_event(
            "session_started",
            session_id=state.session_id,
            scenario_id=state.scenario_id,
            scenario_version=state.scenario_version,
        )
        limit_ms = _limit_ms(scenario)
        return Started(state.session_id, token, limit_ms, limit_ms)

    async def turn(
        self,
        *,
        owner_uid: str,
        state: object,
        text: object,
        uncertain_recognition: bool = False,
        spoken: bool = False,
    ) -> Turned | ConductEnded:
        """Assess the student's turn, then add it and the client's reply, and re-sign.

        Returns ``ConductEnded`` when the turn ends the session for conduct.
        Raises ``StateRejected``, ``InvalidTurn``, ``ConductUnavailable`` or
        ``PersonaUnavailable``. A failure returns no state, so the attempt that
        failed is never signed.

        ``uncertain_recognition`` is the speech recognizer's flag for this turn
        (SAF-3). The text route never sets it, and the signed state is
        text-only, so a voice path must carry the flag in the state before it
        passes ``True`` here.

        ``spoken`` marks a voice turn (#219): a would-be immediate conduct
        ending becomes the one warning instead (``conduct.policy.decide``), and
        the persona is called alongside the assessment (#287).
        """
        verified = self._turnable(owner_uid, state)
        student_text = _turn_text(text)
        if not spoken:
            return await self._assessed_turn(
                verified, student_text, uncertain_recognition, spoken=False
            )
        persona_call = asyncio.create_task(
            self._call_persona(verified.state, _history(verified.state, student_text))
        )
        try:
            return await self._assessed_turn(
                verified,
                student_text,
                uncertain_recognition,
                spoken=True,
                persona_call=persona_call,
            )
        finally:
            await _stop(persona_call)

    async def _assessed_turn(
        self,
        verified: _Verified,
        student_text: str,
        uncertain_recognition: bool,
        *,
        spoken: bool,
        persona_call: "asyncio.Task[_PersonaOutcome] | None" = None,
    ) -> Turned | ConductEnded:
        """The turn once its state and text are valid.

        ``persona_call`` is a spoken turn's call, already running. The caller
        stops it. Without one, the persona is called here after the assessment.
        """
        current = verified.state
        history = _history(current, student_text)
        action, assessment, conduct_ms = await self._conduct_action(
            current, history[:-1], student_text, uncertain_recognition, spoken
        )
        if action == "terminate":
            # Nothing may wait between this decision and the record: a deadline
            # that landed there would leave the session gradable. So a running
            # persona call is only told to stop here, and the caller waits for it.
            if persona_call is not None:
                persona_call.cancel()
            _log_conduct("conduct_ended", current, assessment)
            # Shielded: a caller's deadline (the voice route's, #219) may cancel
            # this turn, but never the record that keeps the session ungraded.
            await asyncio.shield(self._close_record(verified))
            return ConductEnded()
        warned = action == "warning"
        student = StateTurn(
            speaker="student",
            text=student_text,
            at_ms=_not_before(verified.elapsed_ms, current.turns),
            conduct_warning=warned,
        )
        if persona_call is None:
            outcome = await self._call_persona(current, history)
        else:
            outcome = await persona_call
        reply = _accepted_reply(outcome, current)
        elapsed_ms = self._elapsed_ms(current)
        if elapsed_ms >= verified.limit_ms:
            _reject(Rejection.TIME_LIMIT, current)
        client = StateTurn(
            speaker="client", text=reply, at_ms=max(elapsed_ms, student.at_ms)
        )
        try:
            token = self._codec.sign(
                _with_turns(
                    current,
                    [*current.turns, student, client],
                    conduct_warnings=current.conduct_warnings + warned,
                )
            )
        except StateTooLarge:
            token = None
        if token is None:
            _reject(Rejection.TURN_LIMIT, current)
        if warned:
            # Only once the warning is signed, so a failed turn retried with the
            # same state logs it once.
            _log_conduct("conduct_warning", current, assessment)
        log_event(
            "session_turn",
            session_id=current.session_id,
            duration_ms=outcome.latency_ms,
        )
        return Turned(
            reply,
            token,
            max(0, verified.limit_ms - elapsed_ms),
            "warning" if warned else "none",
            conduct_ms=conduct_ms,
            persona_ms=outcome.latency_ms,
        )

    def check(self, *, owner_uid: str, state: object) -> Checked:
        """Whether ``state`` may take another turn, without calling the persona.

        Runs the same verification and the same time and turn limits as
        ``turn`` and raises the same ``StateRejected``. Nothing is signed.
        """
        verified = self._turnable(owner_uid, state)
        return Checked(
            scenario_id=verified.state.scenario_id,
            remaining_ms=verified.limit_ms - verified.elapsed_ms,
        )

    async def end(self, *, owner_uid: str, state: object) -> Ended | Reported:
        """End the session and hand a gradable one to the grader port.

        Raises ``StateRejected``. With live grading, a gradable session is
        claimed, then graded, and returns ``Reported``; every other outcome is
        an unscored ``Ended``. The completed session lives only in this call
        (R6): nothing here keeps it once the call returns.
        """
        verified = self._verify(owner_uid, state)
        current = verified.state
        if verified.elapsed_ms >= verified.limit_ms + END_GRACE_MS:
            _reject(Rejection.EXPIRED, current)
        ended_by: EndedBy = (
            "time_limit" if verified.elapsed_ms >= verified.limit_ms else "student"
        )
        duration_ms = _duration_ms(verified)
        log_event(
            f"session_ended_{ended_by}",
            session_id=current.session_id,
            duration_ms=duration_ms,
        )
        if not current.turns:
            return Ended("empty_session", ended_by)
        try:
            session = validate_handoff(_handoff(current, ended_by, duration_ms))
        except HandoffRejected:
            return Ended("not_gradable", ended_by)
        if self._records is None:
            return await self._interim_end(session, ended_by)
        if not self._grader.has_capacity():
            # Checked before the claim, so a full instance leaves the session
            # gradable on a later end (T5).
            _grading_failed(
                GradingUnavailable(GradingFailure.BUSY), session.session_id, 0
            )
            return Ended("grading_failed", ended_by)
        claim = await self._claim(self._records, verified)
        if claim != "claimed":
            return Ended(claim, ended_by)
        return await self._grade(session, ended_by)

    async def _interim_end(self, session: CompletedSession, ended_by: EndedBy) -> Ended:
        """Live grading is not configured: always unscored (R10, the #31 behaviour)."""
        try:
            await self._grader.grade(session)
        except GradingUnavailable:
            log_event(
                "grading_unavailable", severity="WARNING", session_id=session.session_id
            )
        return Ended("grading_unavailable", ended_by)

    async def _claim(
        self, records: GradingRecords, verified: _Verified
    ) -> Literal["claimed", "already_ended", "grading_failed"]:
        """Create the session's grading record before grading (R3, R9).

        Fails closed: any failure means no grading.
        """
        session_id = verified.state.session_id
        failure: Exception | None = None
        try:
            async with asyncio.timeout(RECORD_ATTEMPT_S):
                created = await records.claim(session_id, _record_expiry(verified))
        except Exception as error:  # noqa: BLE001 -- any record failure fails closed
            failure = error
        if failure is not None:
            log_error(
                "grading_record_failed",
                failure,
                code="grading_record_unavailable",
                session_id=session_id,
            )
            return "grading_failed"
        if not created:
            log_event("grading_already_ended", session_id=session_id)
            return "already_ended"
        return "claimed"

    async def _grade(
        self, session: CompletedSession, ended_by: EndedBy
    ) -> Ended | Reported:
        """One grading call. Any failure is ``grading_failed`` (R7)."""
        session_id = session.session_id
        log_event("grading_requested", session_id=session_id)
        started_ms = self._clock.now_ms()
        failure: Exception | None = None
        report: Mapping[str, object] | None = None
        try:
            report = await self._grader.grade(session)
        except Exception as error:  # noqa: BLE001 -- any grader failure fails closed
            failure = error
        duration_ms = max(0, self._clock.now_ms() - started_ms)
        if report is None:
            _grading_failed(failure, session_id, duration_ms)
            return Ended("grading_failed", ended_by)
        log_event("grading_completed", session_id=session_id, duration_ms=duration_ms)
        return Reported(ended_by, report)

    async def _close_record(self, verified: _Verified) -> None:
        """Mark a conduct ending so the session is never graded (#33 2A, R3, R9).

        Two tries within the turn's budget. ALREADY_EXISTS on the second try
        counts as success. It never raises: the conduct ending stands whatever
        happens here (SAF-1).
        """
        records = self._records
        if records is None:
            return
        session_id = verified.state.session_id
        expires_at = _record_expiry(verified)
        failure: Exception | None = None
        for attempt in range(CONDUCT_RECORD_ATTEMPTS):
            try:
                async with asyncio.timeout(RECORD_ATTEMPT_S):
                    created = await records.close(session_id, expires_at)
            except Exception as error:  # noqa: BLE001 -- SAF-1 must not wait on this
                failure = error
                continue
            # On a retry, an existing record may be the first try landing late,
            # so only a first-try "exists" means an end claimed it first (R9).
            if not created and attempt == 0:
                log_event(
                    "conduct_after_end", severity="WARNING", session_id=session_id
                )
            return
        log_error(
            "grading_record_failed",
            failure or Exception(),
            code="conduct_record_unavailable",
            session_id=session_id,
        )

    def _turnable(self, owner_uid: str, token: object) -> _Verified:
        """A verified state under the time limit with room for a turn pair."""
        verified = self._verify(owner_uid, token)
        if verified.elapsed_ms >= verified.limit_ms:
            _reject(Rejection.TIME_LIMIT, verified.state)
        if len(verified.state.turns) + 2 > MAX_STATE_TURNS:
            _reject(Rejection.TURN_LIMIT, verified.state)
        return verified

    def _verify(self, owner_uid: str, token: object) -> _Verified:
        try:
            state = self._codec.verify(token)
        except StateRejected as error:
            reason = error.reason
        else:
            return self._check(owner_uid, state)
        _reject(reason, None)

    def _check(self, owner_uid: str, state: SessionState) -> _Verified:
        if state.owner_uid != owner_uid:
            _reject(Rejection.FOREIGN, state)
        scenario = self._scenario_for(state)
        if scenario is None:
            _reject(Rejection.SCENARIO, state)
        if state.started_at_ms > self._clock.now_ms() + FUTURE_START_TOLERANCE_MS:
            _reject(Rejection.INVALID, state)
        return _Verified(state, scenario, _limit_ms(scenario), self._elapsed_ms(state))

    def _scenario_for(self, state: SessionState) -> Scenario | None:
        try:
            scenario = self._catalogue.startable(state.scenario_id)
        except ScenarioUnavailable:
            return None
        if scenario.version != state.scenario_version:
            return None
        if scenario.requires_opt_in != state.crisis_opt_in:
            return None
        return scenario

    def _elapsed_ms(self, state: SessionState) -> int:
        return max(0, self._clock.now_ms() - state.started_at_ms)

    async def _conduct_action(
        self,
        state: SessionState,
        prior: Sequence[PersonaMessage],
        text: str,
        uncertain_recognition: bool,
        spoken: bool = False,
    ) -> tuple[ConductAction, Assessment, int]:
        """The SAF action for ``text``, its assessment and how long that took.

        Any failure of the classifier, including a result that is not an
        ``Assessment``, fails closed with ``ConductUnavailable`` (R7).
        """
        started_ms = self._clock.now_ms()
        failure: Exception | None = None
        assessment: Assessment | None = None
        try:
            result = await self._conduct.assess(
                scenario_id=state.scenario_id, history=prior, turn=text
            )
        except Exception as error:  # noqa: BLE001 -- any adapter failure fails closed
            failure = error
        else:
            assessment = result if isinstance(result, Assessment) else None
        latency_ms = max(0, self._clock.now_ms() - started_ms)
        if assessment is None:
            _conduct_failed(failure or ConductUnavailable(), state, latency_ms)
        action = decide(
            assessment,
            uncertain_recognition=uncertain_recognition,
            warnings_so_far=state.conduct_warnings,
            spoken=spoken,
        )
        return action, assessment, latency_ms

    async def _call_persona(
        self, state: SessionState, history: Sequence[PersonaMessage]
    ) -> _PersonaOutcome:
        """The persona's reply as valid turn text, or why there is none.

        It logs nothing, because on a spoken turn the assessment may still drop
        the outcome. ``_accepted_reply`` logs a failure that counts.
        """
        started_ms = self._clock.now_ms()
        failure: PersonaUnavailable | None = None
        text: str | None = None
        try:
            reply = await self._persona.reply(
                system_prompt=self._prompts.for_scenario(state.scenario_id),
                history=history,
            )
        except PersonaUnavailable as error:
            failure = error
        else:
            text = valid_turn_text(reply.text)
        latency_ms = max(0, self._clock.now_ms() - started_ms)
        return _PersonaOutcome(text, failure, latency_ms)


def _grading_failed(
    failure: Exception | None, session_id: str, duration_ms: int
) -> None:
    """Log a failed grading call by class, fixed code and status only (R7, R8)."""
    error = failure if failure is not None else GradingUnavailable()
    if isinstance(error, GradingUnavailable):
        code, status = error.failure.value, error.status_code
    else:
        code, status = GradingFailure.UNAVAILABLE.value, None
    log_error(
        "grading_failed",
        error,
        code=code,
        status_code=status,
        duration_ms=duration_ms,
        session_id=session_id,
    )


def _record_expiry(verified: _Verified) -> datetime:
    """When the grading record may go: an hour after the session could last end.

    Anchored on the verified ``started_at_ms``, never the writer's clock alone.
    """
    expires_ms = (
        verified.state.started_at_ms
        + verified.limit_ms
        + END_GRACE_MS
        + FUTURE_START_TOLERANCE_MS
        + RECORD_RETENTION_MS
    )
    return datetime.fromtimestamp(expires_ms / 1000, tz=UTC)


def _history(state: SessionState, student_text: str) -> list[PersonaMessage]:
    """The conversation so far, ending with the student's new turn."""
    return [
        *(PersonaMessage(turn.speaker, turn.text) for turn in state.turns),
        PersonaMessage("student", student_text),
    ]


async def _stop(call: "asyncio.Task[_PersonaOutcome]") -> None:
    """Cancel ``call`` if it still runs, and wait until it has stopped.

    Its result is dropped. ``gather`` also collects an error raised while it
    stops, which asyncio would otherwise print, message and all (POLICY DAT-7).
    """
    if not call.cancelling():
        call.cancel()
    await asyncio.gather(call, return_exceptions=True)


def _accepted_reply(outcome: _PersonaOutcome, state: SessionState) -> str:
    """The reply's text, or log the failure and raise it."""
    if outcome.text is None:
        failure = outcome.failure or PersonaUnavailable(PersonaFailure.BAD_REPLY)
        _persona_failed(failure, state, outcome.latency_ms)
    return outcome.text


def _persona_failed(
    failure: PersonaUnavailable, state: SessionState, latency_ms: int
) -> NoReturn:
    log_error(
        "persona_failed",
        failure,
        code=failure.code.value,
        status_code=failure.status_code,
        duration_ms=latency_ms,
        session_id=state.session_id,
    )
    failure.__cause__ = None
    failure.__suppress_context__ = True
    raise failure


def _log_conduct(
    event: Literal["conduct_warning", "conduct_ended"],
    state: SessionState,
    assessment: Assessment,
) -> None:
    """A conduct decision as metadata only: never the turn text (SAF-3, R6)."""
    log_event(
        event,
        severity="WARNING",
        session_id=state.session_id,
        conduct_category=assessment.category,
        conduct_confidence=assessment.confidence,
    )


def _conduct_failed(
    failure: Exception, state: SessionState, latency_ms: int
) -> NoReturn:
    """Log the failure by class and fixed code, then raise a fresh, unchained one.

    The code is the adapter's fixed ``ConductFailure`` reason when it gave
    one, else ``conduct_unavailable``.
    """
    reason = failure.reason if isinstance(failure, ConductUnavailable) else None
    status = failure.status_code if isinstance(failure, ConductUnavailable) else None
    log_error(
        "conduct_unavailable",
        failure,
        code=reason.value if reason is not None else ConductUnavailable.code,
        status_code=status,
        duration_ms=latency_ms,
        session_id=state.session_id,
    )
    raise ConductUnavailable()


def _reject(reason: Rejection, state: SessionState | None) -> NoReturn:
    session_id = state.session_id if state is not None else None
    log_event(
        f"state_rejected_{reason.value}", severity="WARNING", session_id=session_id
    )
    raise StateRejected(reason)


def _turn_text(text: object) -> str:
    valid = valid_turn_text(text)
    if valid is None:
        raise InvalidTurn()
    return valid


def _not_before(elapsed_ms: int, turns: Sequence[StateTurn]) -> int:
    return max(elapsed_ms, turns[-1].at_ms) if turns else elapsed_ms


def _limit_ms(scenario: Scenario) -> int:
    return scenario.time_limit_minutes * 60_000


def _duration_ms(verified: _Verified) -> int:
    """Elapsed time capped at the limit, and never before the last turn started."""
    elapsed_ms = _not_before(verified.elapsed_ms, verified.state.turns)
    return min(elapsed_ms, verified.limit_ms)


def _with_turns(
    state: SessionState, turns: list[StateTurn], *, conduct_warnings: int
) -> SessionState:
    return SessionState(
        session_id=state.session_id,
        owner_uid=state.owner_uid,
        scenario_id=state.scenario_id,
        scenario_version=state.scenario_version,
        started_at_ms=state.started_at_ms,
        modality=state.modality,
        crisis_opt_in=state.crisis_opt_in,
        save_transcript=state.save_transcript,
        conduct_warnings=conduct_warnings,
        turns=turns,
    )


def _handoff(
    state: SessionState, ended_by: EndedBy, duration_ms: int
) -> dict[str, object]:
    """The completed-session payload, in the shape ``validate_handoff`` checks."""
    turns: list[dict[str, object]] = []
    for index, turn in enumerate(state.turns, start=1):
        entry: dict[str, object] = {
            "index": index,
            "speaker": turn.speaker,
            "text": turn.text,
            "at_ms": turn.at_ms,
        }
        if turn.speaker == "student":
            entry.update(
                input="text",
                uncertain_recognition=False,
                conduct_warning=turn.conduct_warning,
            )
        turns.append(entry)
    crisis = {"opted_in": True} if state.scenario_id == CRISIS_SCENARIO else None
    return {
        "contract": "cst.completed_session",
        "contract_version": "1.0.0",
        "session_id": state.session_id,
        "owner_uid": state.owner_uid,
        "scenario": {"id": state.scenario_id, "version": state.scenario_version},
        "modality": state.modality,
        "status": "completed",
        "ended_by": ended_by,
        "duration_ms": duration_ms,
        "turns": turns,
        "conduct": {"warnings": state.conduct_warnings},
        "crisis": crisis,
        "save_transcript": state.save_transcript,
    }
