"""The grader port over HTTP: the private grading service's ``POST /v1/grade`` (#68 R1, R6, R7).

One call per gradable ending. The body is exactly what ``encode_handoff``
returns, and the call carries the session service's ID token with the grading
URL as its audience (AG-7), in two headers: Cloud Run's IAM check reads
``X-Serverless-Authorization`` when it is present, so ``Authorization`` reaches
the grading service unchanged and signed, and the grading service checks that
token itself.

Defences, each a fixed rule (threat model T4, T5, T7):

- The URL must be the ``grading`` Cloud Run service URL,
  ``https://grading-<project number>.<region>.run.app``, with no path, port,
  query or user info, so a setting can never point the transcript anywhere
  else.
- No redirects, and no proxy or CA settings from the environment.
- One deadline for the whole call. Only a connect error is retried, once,
  inside the same deadline: the request never reached the grader, so it cannot
  have been graded twice.
- A response is read only for a 200, streamed and capped at 256 KB. It must be
  a JSON object naming ``cst.report`` at major 2, not synthetic, for the same
  scenario and version as the session, ``failed`` reports included. Anything
  else is a failure. A ``failed`` report is still a report: the app shows its
  failure view.
- Every status but 200 is a failure, and its body is never read.
- A per-instance limit on calls in flight. When it is full the call fails at
  once instead of queueing. ``has_capacity`` lets the lifecycle check it
  before it claims the session's grading record.

Every failure raises a ``GradingUnavailable`` with a fixed message, outside any
``except`` block, so it chains nothing: an httpx error carries the URL and its
request, and the request holds the transcript. Nothing is logged here; the
lifecycle logs the failure code and status. Nothing is stored: the body and
the response live only in this call (R6).
"""

import asyncio
import json
import re
from collections.abc import Mapping
from typing import Final

import httpx

from cst_session.gcp_auth import TokenSource, TokenUnavailable
from cst_session.grading import GradingFailure, GradingUnavailable
from cst_session.handoff import CompletedSession, encode_handoff
from cst_session.handoff.validation import _no_constants, _unique_keys

GRADE_PATH: Final = "/v1/grade"
DEFAULT_TIMEOUT_S: Final = 130.0
DEFAULT_MAX_IN_FLIGHT: Final = 10
MAX_REPORT_BYTES: Final = 256 * 1024
REPORT_CONTRACT: Final = "cst.report"

# The grading service's deterministic Cloud Run URL,
# https://grading-<project number>.<region>.run.app, which infra/session-grading
# sets. Nothing else, so no setting can send a transcript to another host or
# another service.
_GRADING_URL = re.compile(
    r"https://grading-[0-9]{1,20}\.[a-z]{2,12}-[a-z]{2,12}[0-9]{1,2}\.run\.app",
    re.ASCII,
)
_MAJOR_2 = re.compile(r"2\.[0-9]{1,4}\.[0-9]{1,4}", re.ASCII)


class GradingConfigError(ValueError):
    """A grading setting is not allowed. Stops startup. Never shows the value."""


def checked_grading_url(url: str) -> str:
    """``url`` when it is a Cloud Run service URL, else raise ``GradingConfigError``."""
    if not isinstance(url, str) or _GRADING_URL.fullmatch(url) is None:
        raise GradingConfigError(
            "CST_GRADING_URL is not the grading Cloud Run service URL."
        )
    return url


class HttpGrader:
    """``GraderPort`` over the private grading service."""

    def __init__(
        self,
        *,
        url: str,
        tokens: TokenSource,
        timeout_s: float = DEFAULT_TIMEOUT_S,
        max_in_flight: int = DEFAULT_MAX_IN_FLIGHT,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        if timeout_s <= 0 or max_in_flight < 1:
            raise GradingConfigError("The grading timeout and capacity must be positive.")
        self._endpoint = checked_grading_url(url) + GRADE_PATH
        self._tokens = tokens
        self._timeout_s = timeout_s
        self._slots = asyncio.Semaphore(max_in_flight)
        self._client = httpx.AsyncClient(
            transport=transport,
            follow_redirects=False,
            trust_env=False,
            verify=True,
            timeout=httpx.Timeout(timeout_s),
        )

    def __repr__(self) -> str:
        return "HttpGrader()"

    def has_capacity(self) -> bool:
        """Whether a call could start now, without queueing (T5)."""
        return not self._slots.locked()

    async def grade(self, session: CompletedSession) -> Mapping[str, object]:
        """The grader's report for ``session``, or raise ``GradingUnavailable``."""
        if self._slots.locked():
            raise GradingUnavailable(GradingFailure.BUSY)
        async with self._slots:
            status, raw, failure = await self._call(encode_handoff(session))
        if failure is not None:
            raise GradingUnavailable(failure, status_code=status)
        report = _checked_report(raw, session)
        if report is None:
            raise GradingUnavailable(GradingFailure.BAD_RESPONSE, status_code=status)
        return report

    async def aclose(self) -> None:
        await self._client.aclose()

    async def _call(
        self, body: bytes
    ) -> tuple[int | None, bytes | None, GradingFailure | None]:
        """The status, the capped body of a 200, and the failure, if any.

        Every exception becomes a failure code here, so the caller raises
        outside any ``except`` block.
        """
        status: int | None = None
        raw: bytes | None = None
        failure: GradingFailure | None = None
        try:
            async with asyncio.timeout(self._timeout_s):
                token = await asyncio.to_thread(self._tokens.token)
                status, raw = await self._post_once_more_on_connect_error(token, body)
        except TimeoutError:
            failure = GradingFailure.TIMEOUT
        except TokenUnavailable:
            failure = GradingFailure.AUTH
        except httpx.TimeoutException:
            failure = GradingFailure.TIMEOUT
        except httpx.HTTPError:
            failure = GradingFailure.UNREACHABLE
        if failure is not None:
            return None, None, failure
        if status != 200:
            return status, None, GradingFailure.HTTP_ERROR
        if raw is None:
            return status, None, GradingFailure.TOO_LARGE
        return status, raw, None

    async def _post_once_more_on_connect_error(
        self, token: str, body: bytes
    ) -> tuple[int, bytes | None]:
        try:
            return await self._post(token, body)
        except httpx.ConnectError:
            # Not connected, so not sent: a retry cannot grade twice.
            pass
        return await self._post(token, body)

    async def _post(self, token: str, body: bytes) -> tuple[int, bytes | None]:
        """The status and, for a 200 only, the body up to the cap (``None`` over it)."""
        async with self._client.stream(
            "POST",
            self._endpoint,
            content=body,
            headers={
                # Cloud Run IAM checks this one and may strip its signature;
                # Authorization then reaches the grading service unchanged.
                "X-Serverless-Authorization": f"Bearer {token}",
                "Authorization": f"Bearer {token}",
                "Content-Type": "application/json",
                "Accept": "application/json",
            },
        ) as response:
            if response.status_code != 200:
                return response.status_code, None
            chunks: list[bytes] = []
            size = 0
            async for chunk in response.aiter_bytes():
                size += len(chunk)
                if size > MAX_REPORT_BYTES:
                    return response.status_code, None
                chunks.append(chunk)
            return response.status_code, b"".join(chunks)


def _checked_report(
    raw: bytes | None, session: CompletedSession
) -> dict[str, object] | None:
    """The decoded report when it is a real ``cst.report`` 2.x for this session.

    The app's report reader validates the rest of the document (#38).
    """
    if raw is None:
        return None
    try:
        report = json.loads(
            raw.decode("utf-8"),
            object_pairs_hook=_unique_keys,
            parse_constant=_no_constants,
        )
    except (ValueError, RecursionError):
        return None
    if not isinstance(report, dict):
        return None
    version = report.get("contract_version")
    if (
        report.get("contract") != REPORT_CONTRACT
        or not isinstance(version, str)
        or _MAJOR_2.fullmatch(version) is None
        or report.get("synthetic") is not False
        or not _for_this_session(report, session)
    ):
        return None
    return report


def _for_this_session(report: dict[str, object], session: CompletedSession) -> bool:
    """A report names this session's scenario and version, ``failed`` included."""
    expected = {"id": session.scenario.id, "version": session.scenario.version}
    return report.get("scenario") == expected
