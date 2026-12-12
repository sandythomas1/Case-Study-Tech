"""Deployment-injected, exact-configuration #47 gate; no production approvals."""

import hashlib
from dataclasses import dataclass
from typing import Literal

from cst_session.handoff.contract import CompletedSession

from cst_grading.contracts import Anchors, scenario_bytes

PROMPT_VERSION = "1.2.0"
POLICY_VERSION = "1.2.0"
MODEL = "gemini-4-argon"
GENERATION_CONFIG = b'{"candidateCount":1,"maxOutputTokens":16000,"responseMimeType":"application/json","temperature":0}'


@dataclass(frozen=True)
class Configuration:
    provider: str
    model: str
    prompt_version: str
    prompt_digest: str
    rubric_id: str
    rubric_version: str
    rubric_digest: str
    scoring_policy_version: str
    scoring_policy_digest: str
    scenario_id: str
    scenario_version: str
    scenario_digest: str
    generation_digest: str


@dataclass(frozen=True)
class Approval:
    """Trusted #47 metadata only. Construction is never exposed to model or client."""
    configuration: Configuration
    label_set_version: str
    label_set_checksum: str
    gate_evidence: str
    status: Literal["approved"] = "approved"


@dataclass(frozen=True)
class Calibration:
    approvals: tuple[Approval, ...] = ()

    def allows(self, configuration: Configuration, anchors: Anchors) -> bool:
        if anchors.rubric().approval_status != "approved":
            return False
        return any(a.configuration == configuration and a.status == "approved"
                   and bool(a.label_set_version) and len(a.label_set_checksum) == 64
                   and all(c in "0123456789abcdef" for c in a.label_set_checksum)
                   and bool(a.gate_evidence) for a in self.approvals)


def _scoring_policy_digest() -> str:
    """Fingerprint every module that shapes scoring eligibility, aggregation or reports."""
    from pathlib import Path

    base = Path(__file__).resolve().parent
    h = hashlib.sha256()
    for name in ("calibration.py", "contracts.py", "models.py", "policy.py", "prose.py",
                 "reporting.py"):
        data = (base / name).read_bytes()
        h.update(f"{name}:{len(data)}:".encode("ascii"))
        h.update(data)
    return h.hexdigest()


def identity(anchors: Anchors, session: CompletedSession, prompt: bytes) -> Configuration:
    """Fingerprint configuration artifacts only; never hash conversation content."""
    rubric = anchors.rubric()
    return Configuration(
        "agent_platform", MODEL, PROMPT_VERSION, hashlib.sha256(prompt).hexdigest(),
        rubric.spec_id, rubric.spec_version, anchors.digest, POLICY_VERSION,
        _scoring_policy_digest(),
        session.scenario.id, session.scenario.version,
        hashlib.sha256(scenario_bytes(session.scenario.id)).hexdigest(),
        hashlib.sha256(GENERATION_CONFIG).hexdigest(),
    )
