"""Read-only reuse of #66, #27, #21 and #59; no persona-generation imports."""

import hashlib
import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from check_anchor_spec import validate
from check_report_contract import Rubric
from cst_session.handoff.contract import CompletedSession
from cst_session.handoff.validation import (
    HandoffRejected,
    RejectionReason,
    parse_handoff,
)
from cst_session.scenarios.catalogue import load_catalogue

from cst_grading.models import strict_json

ROOT = Path(__file__).resolve().parents[3]
WEIGHTS = (20, 20, 15, 15, 10, 20)
CATEGORY_IDS = (
    "empathic_engagement", "active_listening_responding", "questioning_exploration",
    "collaboration_autonomy_cultural_humility", "structure_professionalism",
    "scenario_specific_competence",
)


class ConfigurationError(Exception):
    def __init__(self) -> None:
        super().__init__("grading_configuration_invalid")


@dataclass(frozen=True)
class Category:
    id: str
    name: str
    weight: int
    criteria: tuple[tuple[str, tuple[str, ...], tuple[str, ...]], ...]

    def criterion_ids(self, scenario: str) -> tuple[str, ...]:
        return next(ids for key, ids, _ in self.criteria if key in ("*", scenario))

    def required(self, scenario: str) -> tuple[str, ...]:
        return next(ids for key, _, ids in self.criteria if key in ("*", scenario))


@dataclass(frozen=True)
class Anchors:
    """Bytes and tuples prevent shared nested policy mutation; views are fresh copies."""
    raw: bytes = field(repr=False)
    categories: tuple[Category, ...]
    digest: str

    def spec(self) -> dict[str, Any]:
        return json.loads(self.raw)

    def rubric(self) -> Rubric:
        return Rubric.from_spec(self.spec())


def load_anchors(raw: bytes | None = None) -> Anchors:
    """Validate a repository-owned snapshot. Test-only callers may supply a snapshot."""
    if raw is None:
        raw = (ROOT / "rubric/anchor-spec.v1.json").read_bytes()
    try:
        spec = strict_json(raw, limit=512 * 1024)
        if not isinstance(spec, dict) or validate(spec):
            raise ConfigurationError()
        categories = spec["categories"]
        if tuple(c["id"] for c in categories) != CATEGORY_IDS:
            raise ConfigurationError()
        if tuple(c["weight_percent"] for c in categories) != WEIGHTS:
            raise ConfigurationError()
        projected = []
        for c in categories:
            criteria: tuple[tuple[str, tuple[str, ...], tuple[str, ...]], ...]
            if "criteria" in c:
                criteria = (("*", tuple(x["id"] for x in c["criteria"]), ()),)
            else:
                criteria = tuple(
                    (v["scenario"], tuple(x["id"] for x in v["criteria"]),
                     tuple(v["required_criteria"]))
                    for v in c["scenario_variants"]
                )
            projected.append(Category(c["id"], c["name"], c["weight_percent"], criteria))
        return Anchors(bytes(raw), tuple(projected), hashlib.sha256(raw).hexdigest())
    except (ValueError, KeyError, TypeError, RecursionError):
        pass
    raise ConfigurationError()


def accept_handoff(body: bytes) -> CompletedSession:
    """Reparse bytes using #66 and resolve exact vetted scenario/config version."""
    session = parse_handoff(body)
    try:
        # #66 accepts escaped surrogates; reject before model serialization.
        session.model_dump_json().encode("utf-8")
        for turn in session.turns:
            turn.text.encode("utf-8")
    except UnicodeError:
        raise HandoffRejected(RejectionReason.MALFORMED) from None
    scenarios = load_catalogue().scenarios
    if not any(s.id == session.scenario.id and s.version == session.scenario.version
               for s in scenarios):
        raise HandoffRejected(RejectionReason.VERSION_MISMATCH)
    return session


def scenario_bytes(scenario: str) -> bytes:
    """Only callers holding a validated scenario id use this repository path."""
    if scenario not in {"routine_intake", "resistant_client", "crisis_risk"}:
        raise ConfigurationError()
    return (ROOT / f"services/session/cst_session/scenarios/configs/{scenario}.toml").read_bytes()
