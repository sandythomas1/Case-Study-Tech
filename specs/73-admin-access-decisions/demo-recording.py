"""Records the #73 demo: an API transcript of the admin access decisions (AC1 to AC6).

Every call goes to the real FastAPI app built by ``create_app``, in process, with the
in-memory identity and store fakes from services/accounts/tests and synthetic identities
under example.test. No live service, token or credential is involved. Each scene makes its
calls first, asserts the status and body, and only then replays the actual responses in a
captioned terminal page. AC6 replays the service's own log lines, captured during the run.

    uv run --project services/accounts --python 3.12 --with playwright==1.58.0 \
        python specs/73-admin-access-decisions/demo-recording.py OUT_DIR

The video goes to OUT_DIR. Encode it with the pr-demo skill's to_gif.py.
"""

import contextlib
import html
import io
import json
import logging
import sys
from collections import Counter
from datetime import UTC, datetime, timedelta
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path[:0] = [
    str(REPO / "services" / "accounts"),
    str(REPO / "services" / "accounts" / "tests"),
]

from fastapi.testclient import TestClient  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402
from test_accounts import FakeAuth, FakeStore  # noqa: E402

from cst_accounts.api import create_app  # noqa: E402
from cst_accounts.domain import Rejected, Student  # noqa: E402

ADMIN = "admin-owner"
LIST = "/v1/admin/access-requests"
DECIDE = "/v1/admin/access-decisions"
T0 = datetime(2026, 12, 18, 9, 0, tzinfo=UTC)
CALLERS = {ADMIN, "student-a"}

Block = tuple[str, list[str]]


class DemoAuth(FakeAuth):
    """The test fake, limited to the demo's two synthetic callers."""

    def verify(self, token: str) -> Student:
        if token not in CALLERS:
            raise Rejected()
        return Student(uid=token)


def seed() -> FakeStore:
    """One approved student with a score, eight pending requests and one denied one."""
    store = FakeStore()
    store.access.clear()
    store.access_meta.clear()
    store.records = {"student-a": store_score()}

    def add(uid: str, state: str, at: datetime, version: int = 1) -> None:
        store.access[uid] = state
        store.access_meta[uid] = {
            "display_name": f"Demo {uid}",
            "email": f"{uid}@example.test",
            "requested_at": at,
            "decided_at": None,
            "version": version,
            "decisions": [],
        }

    add("student-a", "approved", T0 - timedelta(days=3), version=2)
    add("student-b", "approved", T0 - timedelta(days=2), version=2)
    add("student-d1", "denied", T0 - timedelta(days=1), version=2)
    for n in range(1, 9):
        add(f"student-p{n}", "pending", T0 - timedelta(minutes=7 * n))
    return store


def store_score() -> list[dict[str, object]]:
    from test_accounts import score_record

    return [score_record("routine_intake", "record-a1", level=3)]


def as_(uid: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {uid}"}


def show(response) -> str:  # noqa: ANN001 - httpx.Response
    return f"→ {response.status_code} {response.text}"


def queue_rows(response) -> list[str]:  # noqa: ANN001
    body = response.json()
    rows = [
        f"  {item['uid']:<11} {item['state']:<8} v{item['version']}  {item['requested_at']}"
        for item in body["requests"]
    ]
    cursor = body["next_cursor"]
    shown = "null" if cursor is None else f'"{cursor[:14]}…"'
    return [f"→ {response.status_code}  {len(body['requests'])} requests", *rows, f"  next_cursor: {shown}"]


def decide(client: TestClient, uid: str, action: str, version: int, caller: str = ADMIN, **extra):  # noqa: ANN201
    return client.post(
        DECIDE, headers=as_(caller), json={"uid": uid, "action": action, "version": version, **extra}
    )


def body_of(uid: str, action: str, version: int) -> str:
    return json.dumps({"uid": uid, "action": action, "version": version})


def scene_ac1(client: TestClient, store: FakeStore) -> list[Block]:
    refused_list = client.get(LIST, headers=as_("student-a"))
    forged = decide(client, "student-p1", "approve", 1, caller="student-a", admin=True, role="admin")
    forged_header = client.get(LIST, headers={**as_("student-a"), "X-Admin": "true"})
    for response in (refused_list, forged, forged_header):
        assert response.status_code == 403 and response.json() == {"detail": "not_authorized"}
    assert store.access["student-p1"] == "pending"
    listed = client.get(f"{LIST}?limit=3", headers=as_(ADMIN))
    assert listed.status_code == 200
    assert [i["uid"] for i in listed.json()["requests"]] == ["student-p1", "student-p2", "student-p3"]
    return [
        ("$ GET /v1/admin/access-requests            # as student-a (approved student)", [show(refused_list)]),
        ('$ POST /v1/admin/access-decisions {…, "admin": true, "role": "admin"}  # as student-a',
         [show(forged), "  student-p1 is still pending"]),
        ("$ GET /v1/admin/access-requests  X-Admin: true   # as student-a", [show(forged_header)]),
        ("$ GET /v1/admin/access-requests?limit=3   # as the configured admin", queue_rows(listed)),
    ]


def scene_ac2(client: TestClient, store: FakeStore) -> list[Block]:
    valid = [
        ("student-p1", "approve", 1, "approved", "approve a pending request"),
        ("student-p2", "deny", 1, "denied", "deny a pending request"),
        ("student-b", "revoke", 2, "denied", "revoke an approved account"),
        ("student-d1", "approve", 2, "approved", "re-approve a denied account"),
    ]
    blocks: list[Block] = []
    for uid, action, version, state, label in valid:
        response = decide(client, uid, action, version)
        assert response.status_code == 200, response.text
        assert (response.json()["state"], response.json()["version"]) == (state, version + 1)
        blocks.append((f"$ POST decide {body_of(uid, action, version)}   # {label}", [show(response)]))
    for uid, action, version, why in [
        ("student-p3", "revoke", 1, "revoke a pending request"),
        ("student-p1", "approve", 2, "approve an approved one"),
    ]:
        before = store.access[uid]
        response = decide(client, uid, action, version)
        assert response.status_code == 409 and response.json() == {"detail": "invalid_transition"}
        assert store.access[uid] == before
        blocks.append((f"$ POST decide {body_of(uid, action, version)}   # {why}", [show(response), f"  {uid} is still {before}"]))
    return blocks


def record_line(store: FakeStore, uid: str) -> str:
    meta = store.access_meta[uid]
    return f"  {uid}: state={store.access[uid]} version={meta['version']} decisions={len(meta['decisions'])}"


def scene_ac3(client: TestClient, store: FakeStore) -> list[Block]:
    before = record_line(store, "student-p1")
    snapshot = (store.access["student-p1"], json.dumps(store.access_meta["student-p1"], default=str))
    response = decide(client, "student-p1", "revoke", 1)
    assert response.status_code == 409 and response.content == b'{"detail":"version_conflict"}'
    after = record_line(store, "student-p1")
    assert (store.access["student-p1"], json.dumps(store.access_meta["student-p1"], default=str)) == snapshot
    return [
        ("# stored record before", [before]),
        (f"$ POST decide {body_of('student-p1', 'revoke', 1)}   # stale: the record is at version 2",
         [show(response)]),
        ("# stored record after: byte-for-byte unchanged", [after]),
    ]


def scene_ac4(client: TestClient, store: FakeStore) -> list[Block]:
    student = as_("student-a")
    first = client.get("/v1/scores", headers=student)
    assert first.status_code == 200 and len(first.json()["entries"]) == 1
    revoke = decide(client, "student-a", "revoke", 2)
    assert revoke.status_code == 200 and revoke.json()["state"] == "denied"
    blocked = client.get("/v1/scores", headers=student)
    assert blocked.status_code == 403 and blocked.json() == {"detail": "access_not_approved"}
    again = client.post("/v1/access/request", headers=student)
    assert again.status_code == 403 and again.json() == {"detail": "access_denied"}
    kept = [record["record_id"] for record in store.records["student-a"]]
    assert kept == ["record-a1"]
    return [
        ("$ GET /v1/scores   # as student-a, before", [f"→ {first.status_code}  {len(first.json()['entries'])} score entry"]),
        (f"$ POST decide {body_of('student-a', 'revoke', 2)}   # as the admin", [show(revoke)]),
        ("$ GET /v1/scores   # as student-a, the very next request", [show(blocked)]),
        ("$ POST /v1/access/request   # as student-a, asking again", [show(again)]),
        ("# stored scores for student-a", [f"  {kept} (not deleted)"]),
    ]


def scene_ac5(client: TestClient) -> list[Block]:
    page1 = client.get(f"{LIST}?limit=4", headers=as_(ADMIN))
    cursor = page1.json()["next_cursor"]
    assert page1.status_code == 200 and cursor
    page2 = client.get(f"{LIST}?limit=4&cursor={cursor}", headers=as_(ADMIN))
    assert page2.status_code == 200 and page2.json()["next_cursor"] is None
    uids = [i["uid"] for p in (page1, page2) for i in p.json()["requests"]]
    times = [i["requested_at"] for p in (page1, page2) for i in p.json()["requests"]]
    assert uids == [f"student-p{n}" for n in range(3, 9)]
    assert times == sorted(times, reverse=True) and len(set(uids)) == len(uids)
    too_big = client.get(f"{LIST}?limit=51", headers=as_(ADMIN))
    assert too_big.status_code == 400 and too_big.json() == {"detail": "Invalid request."}
    return [
        ("$ GET /v1/admin/access-requests?limit=4   # pending (default)", queue_rows(page1)),
        ("$ GET /v1/admin/access-requests?limit=4&cursor=…   # page 2", queue_rows(page2)),
        ("$ GET /v1/admin/access-requests?limit=51", [show(too_big)]),
    ]


def scene_ac6(client: TestClient, store: FakeStore, logs: io.StringIO) -> list[Block]:
    def fault(uid, decision, version, admin_uid, now):  # noqa: ANN001, ANN202
        meta = store.access_meta[uid]
        raise RuntimeError(f"store fault for {meta['display_name']} <{meta['email']}>")

    store.decide_access = fault
    crashed = decide(client, "student-d1", "revoke", 3)
    assert crashed.status_code == 500
    text = logs.getvalue()
    lines = [line for line in text.splitlines() if line.strip()]
    assert lines, "the run logged nothing"
    for marker in ("@", "example.test", "Demo ", "student-"):
        assert marker not in text, marker
        assert marker not in crashed.text, marker
    events = Counter(json.loads(line)["event"] for line in lines)
    for expected in ("admin_access_refused", "access_approved", "access_denied", "access_revoked",
                     "access_decision_conflict", "access_decision_invalid", "unhandled_error"):
        assert expected in events, expected
    crash = next(json.loads(line) for line in lines if '"unhandled_error"' in line)
    crash_line = json.dumps(crash, separators=(",", ":"))
    return [
        ("# a store fault whose message holds a name and an email", [show(crashed)]),
        ("# every service log line from this whole run, grouped by event", [f"  {n} × {event}" for event, n in events.items()]),
        ("# the fault's log line: its class only", [f"  {crash_line}"]),
        (f"# {len(lines)} log lines checked for '@', 'example.test', names and UIDs", ["  0 matches"]),
    ]


def run_calls() -> list[tuple[str, list[Block]]]:
    store = seed()
    logs = io.StringIO()
    handler = logging.StreamHandler(logs)
    root = logging.getLogger()
    root.addHandler(handler)
    root.setLevel(logging.DEBUG)
    # The test client's request log and the event loop's start-up line, not the service's.
    for name in ("httpx", "httpcore", "asyncio"):
        logging.getLogger(name).setLevel(logging.WARNING)
    try:
        with contextlib.redirect_stdout(logs), contextlib.redirect_stderr(logs), TestClient(
            create_app(DemoAuth(), store, admin_uid=ADMIN), raise_server_exceptions=False
        ) as client:
            scenes = [
                ("AC1 · Only the configured admin can list or decide; forged admin fields get 403", scene_ac1(client, store)),
                ("AC2 · Approve, deny, revoke and re-approve succeed; invalid transitions get 409", scene_ac2(client, store)),
                ("AC3 · A stale version returns a conflict and changes nothing", scene_ac3(client, store)),
                ("AC4 · After a revoke the next protected request is refused; scores remain", scene_ac4(client, store)),
                ("AC5 · Pages are bounded and newest first within the state", scene_ac5(client)),
                ("AC6 · No name or email in any log line, even from a crash", scene_ac6(client, store, logs)),
            ]
    finally:
        root.removeHandler(handler)
    return scenes


def assert_safe(blocks: list[Block]) -> None:
    for cmd, lines in blocks:
        for line in [cmd, *lines]:
            assert str(REPO) not in line and "\\Users\\" not in line, f"local path on screen: {line}"
            assert "Bearer" not in line, f"credential on screen: {line}"


def colour(line: str) -> str:
    if line.startswith("→ 2") or "unchanged" in line or "0 matches" in line or "not deleted" in line:
        return "#86efac"
    if line.startswith(("→ 4", "→ 5")):
        return "#fcd34d"
    return "#e5e7eb"


def scene_html(caption: str, blocks: list[Block]) -> str:
    body = "".join(
        f'<div class="l" style="color:#93c5fd;margin-top:9px">{html.escape(cmd)}</div>'
        + "".join(
            f'<div class="l" style="color:{colour(line)}">{html.escape(line)}</div>' for line in lines
        )
        for cmd, lines in blocks
    )
    return (
        '<body style="margin:0;background:#0b1220;color:#e5e7eb;font:15px/1.5 Consolas,monospace;'
        'padding:18px 28px 80px">'
        '<h2 style="font:600 21px system-ui,sans-serif;margin:0 0 4px">Admin access decisions (#73)'
        " · real responses from the accounts API, synthetic data</h2>"
        f"{body}"
        '<div style="position:fixed;left:0;right:0;bottom:0;padding:14px 24px;'
        'background:rgba(17,24,39,.95);color:#fff;font:600 20px system-ui,sans-serif">'
        f"{html.escape(caption)}</div>"
        "<style>.l{visibility:hidden;white-space:pre-wrap;overflow-wrap:anywhere}</style></body>"
    )


REVEAL_JS = """async (ms) => {
  for (const el of document.querySelectorAll('.l')) {
    el.style.visibility = 'visible';
    await new Promise(r => setTimeout(r, ms));
  }
}"""


def main(out_dir: Path) -> None:
    scenes = run_calls()
    for _, blocks in scenes:
        assert_safe(blocks)
    with sync_playwright() as p:
        browser = p.chromium.launch()
        context = browser.new_context(
            viewport={"width": 1280, "height": 800},
            record_video_dir=str(out_dir),
            record_video_size={"width": 1280, "height": 800},
        )
        page = context.new_page()
        for caption, blocks in scenes:
            count = sum(len(lines) + 1 for _, lines in blocks)
            page.set_content(scene_html(caption, blocks))
            page.evaluate(REVEAL_JS, min(90, 1100 // count))
            page.wait_for_timeout(3500)
        context.close()
        browser.close()


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: demo-recording.py OUT_DIR")
    main(Path(sys.argv[1]))
