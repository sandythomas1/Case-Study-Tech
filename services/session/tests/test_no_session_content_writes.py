"""No service code can persist session content: Firestore writes and file writes (#39, T6).

A static scan of every ``cst_*`` package in the service. It parses source, so
it cannot see a name built at run time; review covers that, and
``tests/test_session_firestore_audit.py`` (session, with the emulator) checks
the running service.

- **Firestore.** Only the modules listed per service may import a Firestore
  or Datastore client, or call ``collection``, ``collection_group``,
  ``document``, ``batch``, ``transaction`` or ``bulk_writer`` on any client,
  so a client injected into another module is caught too. In the session
  service the listed modules may not call any write method at all: it only
  point-reads the access record and deletion marker. The one exception is a
  create-only module (``CREATE_ONLY_MODULES``), the content-free grading
  record (#68, POLICY DAT-2): its only write is ``create()``, on its one
  pinned collection, with a dict literal of exactly its fixed field names.
  The accounts service
  writes its own account records, so there every ``collection(...)`` and
  ``collection_group(...)`` name must be one of its account collections, a
  ``document(...)`` must hang off one of them, and its id may not hold a
  ``/`` path. None of those collections holds session content.
- **Files.** No module may open a file, write one, make a directory or a
  temporary file, or load a module that stores data on disk (``tempfile``,
  ``shutil``, ``sqlite3``, ``shelve``, ``dbm``, ``pickle``), except the files
  on the allow-list, each with its reason.
- **Log sinks.** No module may load ``loguru``, ``structlog``, ``logbook`` or
  ``logging.handlers``, or build a file, socket, syslog, HTTP, mail or queue
  handler. There is no allow-list: logs leave only through the helper.
- **Print.** Ruff's ``T20`` rule bans ``print`` and ``pprint`` and ``LOG015``
  bans the root logger, and ``tests/test_logging_calls.py`` checks the rest of
  the logging rules. This file pins that both rules stay selected.
- **Boundary.** The accounts package imports nothing from ``cst_session``, so
  session content has no code path into it.

Every list here is a list of names, so it is a limit, not proof: a sink
reached under a name it doesn't know (a new client library, a name built at
run time) passes. Review and the runtime audits cover that.

``ALLOWED_SESSION_CONTENT_STORES`` (``tests/audit_markers.py``) is empty, so a
store for session content is never on these lists. The same file runs in every
service and picks its lists by service directory name.
"""

import ast
import tomllib
from collections.abc import Iterator, Mapping
from dataclasses import dataclass
from pathlib import Path

import pytest

SERVICE_ROOT = Path(__file__).resolve().parents[1]
SERVICE = SERVICE_ROOT.name

FIRESTORE_MODULES = (
    "google.cloud.firestore",
    "google.cloud.firestore_v1",
    "google.cloud.datastore",
    "firebase_admin.firestore",
)
# Modules that may import a Firestore client, per service, each with its reason.
FIRESTORE_IMPORT_ALLOW_LIST: dict[str, dict[str, str]] = {
    "accounts": {
        "cst_accounts/main.py": "Builds the client and hands it to the store.",
        "cst_accounts/store.py": "Reads and writes the account records only.",
    },
    "session": {
        "cst_session/main.py": (
            "Builds the clients for the access reader and the grading record."
            " Never writes."
        ),
        "cst_session/identity/store.py": (
            "Point-reads the access record and the deletion marker. Never writes."
        ),
        "cst_session/grading_record.py": (
            "Creates the content-free grading record (#68): create() only, on"
            " claims/{session_id} in the grading-records database, with the"
            " created_at and expires_at fields only."
        ),
    },
}


@dataclass(frozen=True)
class CreateOnly:
    """A module whose only Firestore write is ``create()`` with fixed fields."""

    collection: str
    fields: frozenset[str]


# Modules that may create documents and do nothing else, per service. Each is
# also in FIRESTORE_IMPORT_ALLOW_LIST. None of them holds session content.
CREATE_ONLY_MODULES: dict[str, dict[str, CreateOnly]] = {
    "session": {
        "cst_session/grading_record.py": CreateOnly(
            collection="claims", fields=frozenset({"created_at", "expires_at"})
        ),
    },
}
# Firestore client methods that write, or open a write.
FIRESTORE_WRITE_METHODS = frozenset(
    {
        "set",
        "add",
        "update",
        "create",
        "delete",
        "batch",
        "bulk_writer",
        "transaction",
        "transactional",
        "commit",
        "recursive_delete",
    }
)
# Calls that reach Firestore on any client, imported or injected. Outside the
# allow-list none may appear.
FIRESTORE_ACCESS_CALLS = frozenset(
    {
        "collection",
        "collection_group",
        "document",
        "batch",
        "transaction",
        "bulk_writer",
    }
)
# Services whose Firestore modules may write. Their collection names are pinned.
WRITING_SERVICES: dict[str, frozenset[str]] = {
    # The access record, the deletion marker and the student's own scores.
    # None of them holds session content (POLICY DAT-1).
    "accounts": frozenset({"access", "account_deletions", "students", "scores"}),
}
# Services that may only read. Their collection names are pinned too, so an
# allow-listed module can't hand a reference to another collection to code
# outside the allow-list.
READING_SERVICES: dict[str, frozenset[str]] = {
    # The access gate's point reads (cst_session/identity/store.py).
    "session": frozenset({"access", "account_deletions"}),
}

STORAGE_MODULES = ("tempfile", "shutil", "sqlite3", "shelve", "dbm", "pickle")
FILE_WRITE_CALLS = frozenset(
    {
        "open",
        "write_text",
        "write_bytes",
        "mkdir",
        "makedirs",
        "touch",
        "mkstemp",
        "mkdtemp",
        "NamedTemporaryFile",
        "TemporaryFile",
    }
)
# Files that may write to disk, per service, each with its reason.
FILE_WRITE_ALLOW_LIST: dict[str, dict[str, str]] = {
    "session": {
        "cst_session/handoff/export.py": (
            "A developer command that writes the committed handoff JSON Schema."
            " The schema holds no session content, and the service never runs it."
        ),
    },
}


def packages(root: Path) -> Iterator[tuple[str, ast.Module]]:
    for path in sorted(root.glob("cst_*/**/*.py")):
        if "__pycache__" in path.parts:
            continue
        relative = path.relative_to(root).as_posix()
        yield relative, ast.parse(path.read_text(encoding="utf-8"), filename=relative)


def imported_modules(tree: ast.AST) -> list[tuple[int, str]]:
    found: list[tuple[int, str]] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            found += [(node.lineno, alias.name) for alias in node.names]
        elif isinstance(node, ast.ImportFrom) and node.module and node.level == 0:
            found.append((node.lineno, node.module))
            found += [
                (node.lineno, f"{node.module}.{alias.name}") for alias in node.names
            ]
    return found


def _under(name: str, modules: tuple[str, ...]) -> bool:
    return any(name == module or name.startswith(module + ".") for module in modules)


def called_name(node: ast.Call) -> str | None:
    if isinstance(node.func, ast.Attribute):
        return node.func.attr
    if isinstance(node.func, ast.Name):
        return node.func.id
    return None


def firestore_violations(
    root: Path,
    allowed: dict[str, str],
    collections: frozenset[str] | None,
    may_write: bool | None = None,
    create_only: Mapping[str, CreateOnly] | None = None,
) -> list[str]:
    """Firestore use outside ``allowed``, and writes or unknown paths inside it.

    Outside ``allowed``, a Firestore import or any call that reaches a
    collection, a document, a batch or a transaction is found, even on a client
    that was injected rather than imported. Inside it, ``collections`` pins the
    collection names (None leaves them unpinned), and a service that may not
    write is refused every write. ``may_write`` defaults to whether names are
    pinned. A module in ``create_only`` is held to its own rule instead.
    """
    if may_write is None:
        may_write = collections is not None
    found: list[str] = []
    for relative, tree in packages(root):
        imports = [
            (line, name)
            for line, name in imported_modules(tree)
            if _under(name, FIRESTORE_MODULES)
        ]
        if relative not in allowed:
            found += [f"{relative}:{line} imports {name}" for line, name in imports]
            found += [
                f"{relative}:{node.lineno} calls .{called_name(node)}()"
                for node in ast.walk(tree)
                if isinstance(node, ast.Call)
                and called_name(node) in FIRESTORE_ACCESS_CALLS
            ]
            continue
        if create_only and relative in create_only:
            found += _create_only_violations(relative, tree, create_only[relative])
            continue
        found += _inside_violations(relative, tree, collections, may_write)
    return found


def _create_only_violations(
    relative: str, tree: ast.Module, rule: CreateOnly
) -> list[str]:
    """Any write but ``create()``, another collection, or other field names."""
    found = _inside_violations(relative, tree, frozenset({rule.collection}), True)
    constants = _module_constants(tree)
    creates = 0
    for node in ast.walk(tree):
        if _write_decorator(node):
            found.append(f"{relative}:{getattr(node, 'lineno', 0)} opens a transaction")
        if not isinstance(node, ast.Call):
            continue
        name = called_name(node)
        if name in FIRESTORE_WRITE_METHODS and name != "create":
            found.append(f"{relative}:{node.lineno} calls .{name}()")
        if name == "create":
            creates += 1
            keys = _literal_keys(node, constants)
            if keys != rule.fields:
                found.append(f"{relative}:{node.lineno} creates fields {keys!r}")
            if not _on_a_pinned_document(node):
                found.append(f"{relative}:{node.lineno} creates outside a collection")
    if creates == 0:
        found.append(f"{relative} has no create() call")
    return found


def _literal_keys(node: ast.Call, constants: dict[str, object]) -> object:
    """The field names of a ``create({...})`` dict literal, else ``None``."""
    if len(node.args) != 1 or not isinstance(node.args[0], ast.Dict):
        return None
    keys = [
        _literal(key, constants) if key is not None else None
        for key in node.args[0].keys
    ]
    if not all(isinstance(key, str) for key in keys):
        return None
    return frozenset(keys)


def _on_a_pinned_document(node: ast.Call) -> bool:
    """``collection(...).document(...).create(...)``, and nothing else."""
    if not isinstance(node.func, ast.Attribute):
        return False
    document = node.func.value
    return (
        isinstance(document, ast.Call)
        and called_name(document) == "document"
        and isinstance(document.func, ast.Attribute)
        and isinstance(document.func.value, ast.Call)
        and called_name(document.func.value) == "collection"
    )


def _inside_violations(
    relative: str,
    tree: ast.Module,
    collections: frozenset[str] | None,
    may_write: bool,
) -> list[str]:
    found: list[str] = []
    constants = _module_constants(tree)
    for node in ast.walk(tree):
        if not may_write and _write_decorator(node):
            found.append(f"{relative}:{getattr(node, 'lineno', 0)} opens a transaction")
        if not isinstance(node, ast.Call):
            continue
        name = called_name(node)
        if not may_write and name in FIRESTORE_WRITE_METHODS:
            found.append(f"{relative}:{node.lineno} calls .{name}()")
        if collections is None or not node.args:
            continue
        argument = _literal(node.args[0], constants)
        if name in {"collection", "collection_group"} and argument not in collections:
            found.append(f"{relative}:{node.lineno} {name} {argument!r}")
        if name == "document" and isinstance(argument, str) and "/" in argument:
            found.append(f"{relative}:{node.lineno} document path {argument!r}")
        if name == "document" and isinstance(node.func, ast.Attribute):
            # client.document(...) names a whole path; only collection(...).document(...) is pinned.
            parent = node.func.value
            if not (
                isinstance(parent, ast.Call) and called_name(parent) == "collection"
            ):
                found.append(f"{relative}:{node.lineno} document outside a collection")
    return found


def _write_decorator(node: ast.AST) -> bool:
    """A function decorated with ``@firestore.transactional`` or a bare ``@transactional``."""
    if not isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef):
        return False
    return any(
        (isinstance(d, ast.Attribute) and d.attr in FIRESTORE_WRITE_METHODS)
        or (isinstance(d, ast.Name) and d.id in FIRESTORE_WRITE_METHODS)
        for d in node.decorator_list
    )


def _module_constants(tree: ast.Module) -> dict[str, object]:
    constants: dict[str, object] = {}
    for node in tree.body:
        if (
            isinstance(node, ast.Assign)
            and len(node.targets) == 1
            and isinstance(node.targets[0], ast.Name)
            and isinstance(node.value, ast.Constant)
        ):
            constants[node.targets[0].id] = node.value.value
        elif (
            isinstance(node, ast.AnnAssign)
            and isinstance(node.target, ast.Name)
            and isinstance(node.value, ast.Constant)
        ):
            # NAME: Final = "value"
            constants[node.target.id] = node.value.value
    return constants


def _literal(node: ast.expr, constants: dict[str, object]) -> object:
    if isinstance(node, ast.Constant):
        return node.value
    if isinstance(node, ast.Name):
        return constants.get(node.id)
    return None


def file_write_violations(root: Path, allowed: dict[str, str]) -> list[str]:
    found: list[str] = []
    for relative, tree in packages(root):
        if relative in allowed:
            continue
        found += [
            f"{relative}:{line} imports {name}"
            for line, name in imported_modules(tree)
            if _under(name, STORAGE_MODULES)
        ]
        found += [
            f"{relative}:{node.lineno} calls {called_name(node)}()"
            for node in ast.walk(tree)
            if isinstance(node, ast.Call) and called_name(node) in FILE_WRITE_CALLS
        ]
    return found


LOG_SINK_MODULES = ("loguru", "structlog", "logbook", "logging.handlers")
LOG_SINK_CALLS = frozenset(
    {
        "FileHandler",
        "RotatingFileHandler",
        "TimedRotatingFileHandler",
        "WatchedFileHandler",
        "SocketHandler",
        "DatagramHandler",
        "SysLogHandler",
        "HTTPHandler",
        "SMTPHandler",
        "QueueHandler",
    }
)


def log_sink_violations(root: Path) -> list[str]:
    """Any log sink other than the content-free helper's stdout. No allow-list."""
    found: list[str] = []
    for relative, tree in packages(root):
        found += [
            f"{relative}:{line} imports {name}"
            for line, name in imported_modules(tree)
            if _under(name, LOG_SINK_MODULES)
        ]
        found += [
            f"{relative}:{node.lineno} calls {called_name(node)}()"
            for node in ast.walk(tree)
            if isinstance(node, ast.Call) and called_name(node) in LOG_SINK_CALLS
        ]
    return found


def test_the_scan_sees_the_service_packages() -> None:
    assert SERVICE in FIRESTORE_IMPORT_ALLOW_LIST
    assert [relative for relative, _ in packages(SERVICE_ROOT)]


def test_only_the_listed_modules_use_firestore_and_the_session_never_writes() -> None:
    allowed = FIRESTORE_IMPORT_ALLOW_LIST[SERVICE]

    pinned = WRITING_SERVICES.get(SERVICE) or READING_SERVICES.get(SERVICE)
    may_write = SERVICE in WRITING_SERVICES
    create_only = CREATE_ONLY_MODULES.get(SERVICE, {})

    found = firestore_violations(SERVICE_ROOT, allowed, pinned, may_write, create_only)
    assert found == []


def test_every_create_only_module_is_also_on_the_import_list() -> None:
    for service, modules in CREATE_ONLY_MODULES.items():
        assert set(modules) <= set(FIRESTORE_IMPORT_ALLOW_LIST[service]), service


def test_every_service_pins_its_collection_names() -> None:
    assert set(FIRESTORE_IMPORT_ALLOW_LIST) <= set(WRITING_SERVICES) | set(
        READING_SERVICES
    )


def test_no_module_writes_a_file() -> None:
    allowed = FILE_WRITE_ALLOW_LIST.get(SERVICE, {})

    assert file_write_violations(SERVICE_ROOT, allowed) == []


@pytest.mark.parametrize(
    "allow_list", [FIRESTORE_IMPORT_ALLOW_LIST, FILE_WRITE_ALLOW_LIST]
)
def test_every_allow_list_entry_exists_and_has_a_reason(
    allow_list: dict[str, dict[str, str]],
) -> None:
    for relative, reason in allow_list.get(SERVICE, {}).items():
        assert (SERVICE_ROOT / relative).is_file(), relative
        assert reason.strip(), relative


def test_ruff_still_bans_print_and_the_root_logger() -> None:
    config = tomllib.loads((SERVICE_ROOT / "pyproject.toml").read_text("utf-8"))

    assert {"T20", "LOG015"} <= set(config["tool"]["ruff"]["lint"]["select"])


def test_the_accounts_package_imports_nothing_from_the_session_service() -> None:
    accounts = SERVICE_ROOT.parent / "accounts"

    found = [
        f"{relative}:{line} imports {name}"
        for relative, tree in packages(accounts)
        for line, name in imported_modules(tree)
        if _under(name, ("cst_session",))
    ]
    assert found == []


def write_module(root: Path, source: str, name: str = "handler.py") -> str:
    module = root / "cst_demo" / name
    module.parent.mkdir(parents=True, exist_ok=True)
    module.write_text(source, encoding="utf-8")
    return f"cst_demo/{name}"


READS_ONLY = "from google.cloud import firestore\n"


@pytest.mark.parametrize(
    "source",
    [
        READS_ONLY + "client.collection('access').document(uid).set({'a': 1})",
        READS_ONLY + "client.collection('sessions').add({'text': text})",
        READS_ONLY + "ref.update({'x': 1})",
        READS_ONLY + "ref.create({'x': 1})",
        READS_ONLY + "ref.delete()",
        READS_ONLY + "batch = client.batch()",
        READS_ONLY + "client.transaction()",
        READS_ONLY + "client.bulk_writer()",
        READS_ONLY + "@firestore.transactional\ndef f(t): pass",
        READS_ONLY + "client.recursive_delete(ref)",
    ],
)
def test_a_firestore_write_in_a_reader_is_found(tmp_path: Path, source: str) -> None:
    module = write_module(tmp_path, source)

    assert firestore_violations(tmp_path, {module: "reason"}, None) != []


@pytest.mark.parametrize(
    "source",
    [
        "from google.cloud import firestore",
        "import google.cloud.firestore",
        "from google.cloud.firestore_v1 import Client",
        "from firebase_admin import firestore",
        "import google.cloud.datastore as ds",
    ],
)
def test_a_firestore_import_outside_the_list_is_found(
    tmp_path: Path, source: str
) -> None:
    write_module(tmp_path, source)

    assert firestore_violations(tmp_path, {}, None) != []


def test_a_point_read_is_allowed(tmp_path: Path) -> None:
    module = write_module(
        tmp_path, READS_ONLY + "client.collection('access').document(uid).get()"
    )

    assert firestore_violations(tmp_path, {module: "reason"}, None) == []


@pytest.mark.parametrize(
    ("source", "clean"),
    [
        (READS_ONLY + "C = 'access'\nclient.collection(C).document(u).set({})", True),
        (READS_ONLY + "client.collection('students').document(u).delete()", True),
        (READS_ONLY + "client.collection('transcripts').add({'t': t})", False),
        (READS_ONLY + "client.collection(name).add({})", False),
        (READS_ONLY + "client.collection(f'students/{u}/sessions').add({})", False),
    ],
)
def test_a_writing_service_may_use_only_its_collections(
    tmp_path: Path, source: str, clean: bool
) -> None:
    module = write_module(tmp_path, source)
    collections = frozenset({"access", "students"})

    found = firestore_violations(tmp_path, {module: "reason"}, collections)
    assert (found == []) is clean, found


@pytest.mark.parametrize(
    "source",
    [
        "open('x', 'w').write(text)",
        "import io\nio.open('x', 'w')",
        "from pathlib import Path\nPath('x').write_text(text)",
        "from pathlib import Path\nPath('x').write_bytes(b)",
        "from pathlib import Path\nPath('x').open('a')",
        "import os\nos.makedirs('d')",
        "import tempfile",
        "from tempfile import NamedTemporaryFile",
        "import shutil",
        "import sqlite3",
        "import shelve",
        "import pickle",
        "import dbm.dumb",
    ],
)
def test_a_file_write_is_found(tmp_path: Path, source: str) -> None:
    write_module(tmp_path, source)

    assert file_write_violations(tmp_path, {}) != []


def test_an_allow_listed_file_may_write(tmp_path: Path) -> None:
    module = write_module(tmp_path, "open('x', 'w')")

    assert file_write_violations(tmp_path, {module: "reason"}) == []


INJECTED = (
    "class Store:\n    def __init__(self, client):\n        self.client = client\n"
)


@pytest.mark.parametrize(
    "source",
    [
        INJECTED + "    def keep(self, text):\n"
        "        self.client.collection('transcripts').add({'text': text})",
        INJECTED + "    def keep(self, text):\n"
        "        self.client.document('sessions/x').set({'text': text})",
        INJECTED
        + "    def keep(self):\n        return self.client.collection_group('x')",
        INJECTED + "    def keep(self):\n        return self.client.batch()",
        INJECTED + "    def keep(self):\n        return self.client.transaction()",
        INJECTED + "    def keep(self):\n        return self.client.bulk_writer()",
    ],
)
def test_an_injected_client_used_outside_the_list_is_found(
    tmp_path: Path, source: str
) -> None:
    # No Firestore import: the client arrives by injection, as in the services.
    write_module(tmp_path, source)

    assert firestore_violations(tmp_path, {}, None) != []
    assert firestore_violations(tmp_path, {}, frozenset({"transcripts"})) != []


@pytest.mark.parametrize(
    ("source", "clean"),
    [
        (READS_ONLY + "client.document('access/u').set({})", False),
        (READS_ONLY + "client.collection('access').document('a/b').set({})", False),
        (READS_ONLY + "client.collection('access').document(uid).set({})", True),
        (READS_ONLY + "client.collection_group('sessions').stream()", False),
        (READS_ONLY + "client.collection_group('scores').stream()", True),
    ],
)
def test_a_writing_service_may_not_reach_other_paths_by_document_path(
    tmp_path: Path, source: str, clean: bool
) -> None:
    module = write_module(tmp_path, source)

    found = firestore_violations(
        tmp_path, {module: "reason"}, frozenset({"access", "scores"})
    )
    assert (found == []) is clean, found


@pytest.mark.parametrize(
    "source",
    [
        "import loguru",
        "from loguru import logger",
        "import structlog",
        "import logging\nlogging.FileHandler('x.log')",
        "from logging.handlers import RotatingFileHandler\nRotatingFileHandler('x')",
        "import logging.handlers\nlogging.handlers.WatchedFileHandler('x')",
    ],
)
def test_a_log_sink_outside_the_helper_is_found(tmp_path: Path, source: str) -> None:
    module = write_module(tmp_path, source)

    # There is no allow-list: no file may log anywhere but the helper's stdout.
    assert log_sink_violations(tmp_path) != [], module


def test_no_module_uses_another_log_sink() -> None:
    assert log_sink_violations(SERVICE_ROOT) == []


@pytest.mark.parametrize(
    ("source", "clean"),
    [
        (READS_ONLY + "client.collection('access').document(u).get()", True),
        (READS_ONLY + "ref = client.collection('transcripts')", False),
        (READS_ONLY + "client.collection('access').document(u).set({})", False),
    ],
)
def test_a_reading_service_may_only_read_its_collections(
    tmp_path: Path, source: str, clean: bool
) -> None:
    module = write_module(tmp_path, source)
    collections = frozenset({"access", "account_deletions"})

    found = firestore_violations(
        tmp_path, {module: "reason"}, collections, may_write=False
    )
    assert (found == []) is clean, found


CREATES = (
    READS_ONLY
    + "def keep(client, sid, at):\n"
    + "    client.collection('claims').document(sid).create({})\n"
)
FIXED = "create({'created_at': 1, 'at': at})"
CREATE_RULE = CreateOnly(collection="claims", fields=frozenset({"created_at", "at"}))


@pytest.mark.parametrize(
    ("body", "clean"),
    [
        ("{'created_at': firestore.SERVER_TIMESTAMP, 'at': at}", True),
        ("{'created_at': 1, 'at': at, 'text': text}", False),
        ("{'created_at': 1}", False),
        ("data", False),
        ("{**data}", False),
        ("{key: 1, 'at': at}", False),
    ],
)
def test_a_create_only_module_creates_only_its_fixed_fields(
    tmp_path: Path, body: str, clean: bool
) -> None:
    module = write_module(tmp_path, CREATES.replace("create({})", f"create({body})"))

    found = firestore_violations(
        tmp_path, {module: "reason"}, None, False, {module: CREATE_RULE}
    )
    assert (found == []) is clean, found


@pytest.mark.parametrize(
    "line",
    [
        "    client.collection('claims').document(sid).set({'at': at})",
        "    client.collection('claims').document(sid).update({'at': at})",
        "    client.collection('claims').document(sid).delete()",
        "    client.collection('transcripts').document(sid)." + FIXED,
        "    client.document('claims/x')." + FIXED,
        "    ref." + FIXED,
        "    client.batch()",
        "    client.transaction()",
    ],
)
def test_a_create_only_module_is_refused_any_other_write(
    tmp_path: Path, line: str
) -> None:
    source = CREATES.replace("create({})", FIXED) + line + "\n"
    module = write_module(tmp_path, source)

    found = firestore_violations(
        tmp_path, {module: "reason"}, None, False, {module: CREATE_RULE}
    )
    assert found != []


def test_a_create_only_module_outside_the_import_list_is_still_refused(
    tmp_path: Path,
) -> None:
    module = write_module(tmp_path, CREATES.replace("create({})", FIXED))

    assert firestore_violations(tmp_path, {}, None, False, {module: CREATE_RULE}) != []
