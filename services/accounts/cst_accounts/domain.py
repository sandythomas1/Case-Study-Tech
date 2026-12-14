"""Provider-neutral authentication, access, ownership and deletion contracts."""

from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from enum import StrEnum
from typing import Final, Literal, Protocol

from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    StrictInt,
    field_validator,
    model_validator,
)


class Rejected(Exception):
    """Invalid, expired, revoked, or non-Google credential."""


class DeletionPending(Exception):
    """The account has a pending deletion request, so it cannot sign in."""


class Unavailable(Exception):
    """An external dependency failed; access must fail closed."""


class AccessNotApproved(Exception):
    """The account's access record is not approved (POLICY ACC-4, ACC-7)."""


class ProfileUnusable(Exception):
    """The verified token lacks a verified email or carries an unusable name."""


class AccessDenied(Exception):
    """A denied or revoked account cannot request access again (POLICY ACC-6)."""


class AccessState(StrEnum):
    """Owner approval state of an account. A revoked account is ``denied``."""

    MISSING = "missing"
    PENDING = "pending"
    APPROVED = "approved"
    DENIED = "denied"


@dataclass(frozen=True)
class Student:
    uid: str


@dataclass(frozen=True)
class Profile:
    """Verified identity claims an access request records (POLICY DAT-2).

    The name and email never appear in a repr, so a stray log or traceback
    cannot carry them (POLICY DAT-7).
    """

    uid: str
    display_name: str = field(repr=False)
    email: str = field(repr=False)


class Tokens(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)
    id_token: str = Field(min_length=1)
    refresh_token: str = Field(min_length=1)
    expires_in: int = Field(gt=0, le=3600)


HISTORY_CONTRACT: Final = "cst.history"
# 1.1.0 (#224): the optional entry field `sample`, an additive minor (contract v1 §9).
HISTORY_VERSION: Final = "1.1.0"
CRISIS_SCENARIO: Final = "crisis_risk"
ScenarioId = Literal["routine_intake", "resistant_client", "crisis_risk"]


class Overall(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)
    value: float = Field(ge=1, le=5, allow_inf_nan=False)
    display: str = Field(pattern=r"^[1-5]\.[0-9]$")


class CategoryLevel(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)
    id: str = Field(pattern=r"^[a-z][a-z_]{0,63}$")
    level: StrictInt = Field(ge=1, le=5)


class Provenance(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)
    rubric_spec_version: str = Field(pattern=r"^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$")
    scoring_policy_version: str = Field(pattern=r"^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$")


class HistoryEntry(BaseModel):
    """One score record as history shows it (report contract v1 §7). Never narrative content.

    Fields a stored record holds beyond these are ignored, so they never reach the student.
    """

    model_config = ConfigDict(extra="ignore", frozen=True)
    record_id: str = Field(pattern=r"^[a-z0-9-]{1,64}$")
    scenario_id: ScenarioId
    completed_at: AwareDatetime
    overall: Overall
    categories: list[CategoryLevel] = Field(min_length=6, max_length=6)
    safety_result: Literal["met", "not_demonstrated"] | None = None
    provenance: Provenance | None = None
    # #224: only a sample record the owner's demo seed tool wrote carries `sample: true`. A real
    # record has no such field, and its entry has none either.
    sample: Literal[True] | None = None

    @field_validator("sample", mode="before")
    @classmethod
    def _sample_is_exactly_true(cls, value: object) -> object:
        # Lax validation would read 1 as true. A mark that isn't exactly true skips the record.
        if value is not None and value is not True:
            raise ValueError("sample_mark_invalid")
        return value

    @model_validator(mode="after")
    def _safety_only_on_crisis(self) -> "HistoryEntry":
        # REP-4: a crisis entry always has a safety result and no other entry has one.
        if (self.scenario_id == CRISIS_SCENARIO) != (self.safety_result is not None):
            raise ValueError("safety_result_mismatch")
        if len({category.id for category in self.categories}) != len(self.categories):
            raise ValueError("duplicate_category")
        return self

    def as_json(self, completed_at: datetime) -> dict[str, object]:
        entry = self.model_dump(mode="json", exclude={"completed_at", "safety_result", "sample"})
        entry["completed_at"] = completed_at.strftime("%Y-%m-%dT%H:%M:%SZ")
        if self.safety_result is not None:
            entry["safety_result"] = self.safety_result
        if self.sample:
            entry["sample"] = True
        return entry


def history_document(entries: list[HistoryEntry]) -> dict[str, object]:
    """The ``cst.history`` document: newest first by completion time (REP-5).

    Times are whole seconds in UTC (contract v1 §7), which has no ties. Two records saved in the
    same second would tie, so the older one is shown a second earlier. The time only orders the
    list and is never displayed (REP-5).
    """
    newest_first = sorted(entries, key=lambda entry: entry.completed_at, reverse=True)
    shown: list[dict[str, object]] = []
    previous: datetime | None = None
    for entry in newest_first:
        second = entry.completed_at.astimezone(UTC).replace(microsecond=0)
        if previous is not None and second >= previous:
            second = previous - timedelta(seconds=1)
        shown.append(entry.as_json(second))
        previous = second
    return {
        "contract": HISTORY_CONTRACT,
        "contract_version": HISTORY_VERSION,
        "synthetic": False,
        "entries": shown,
    }


@dataclass(frozen=True)
class DeletionRequest:
    uid: str
    requested_at: datetime

    @property
    def deadline(self) -> datetime:
        return self.requested_at + timedelta(days=30)


class IdentityProvider(Protocol):
    def verify(self, token: str) -> Student: ...
    def profile(self, token: str) -> Profile: ...
    def exchange(self, credential: str) -> Tokens: ...
    def refresh(self, refresh_token: str) -> Tokens: ...
    def disable(self, uid: str) -> None: ...
    def delete(self, uid: str) -> None: ...


class AccountStore(Protocol):
    def pending(self, uid: str) -> bool: ...
    def access_state(self, uid: str) -> AccessState: ...
    def request_access(self, profile: Profile, now: datetime) -> AccessState: ...
    def scores(self, uid: str) -> list[dict[str, object]]:
        """The owner's newest score records, each with its document id as ``record_id``."""
        ...
    def request_deletion(self, uid: str, now: datetime) -> DeletionRequest: ...
    def due_deletions(self, now: datetime) -> list[DeletionRequest]: ...
    def erase_student_data(self, uid: str) -> None: ...
    def complete_deletion(self, uid: str, now: datetime) -> None: ...
    def retry_deletion(self, uid: str, now: datetime) -> None: ...
