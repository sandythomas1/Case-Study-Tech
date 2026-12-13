"""Tests for scripts/ci/deploy/gateway_config.py (stdlib unittest only).

The Terraform semantics these tests pin were checked with `terraform console` on 2026-11-22:
rendering the real template both ways was byte-identical to templatefile(). Re-checked on
2026-12-01 (#20) for all four SESSION_SERVICE_URL x SPEECH_BENCH combinations.
Run from the repository root: python -m unittest discover -s scripts/ci/tests
"""

from __future__ import annotations

import base64
import importlib.util
import io
import json
import re
import sys
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path

_ROOT = Path(__file__).resolve().parents[3]
_SCRIPT = _ROOT / "scripts" / "ci" / "deploy" / "gateway_config.py"
_SPEC = importlib.util.spec_from_file_location("gateway_config", _SCRIPT)
assert _SPEC is not None and _SPEC.loader is not None
gateway_config = importlib.util.module_from_spec(_SPEC)
sys.modules["gateway_config"] = gateway_config
_SPEC.loader.exec_module(gateway_config)

TEMPLATE = (
    "host: ${PROJECT_ID}\n"
    "paths:\n"
    "  /health:\n"
    "    address: ${ACCOUNTS_SERVICE_URL}\n"
    '%{ if SESSION_SERVICE_URL != "" ~}\n'
    "  /v1/sessions:\n"
    "    address: ${SESSION_SERVICE_URL}\n"
    "%{ endif ~}\n"
)
VALUES = {
    "PROJECT_ID": "p-1",
    "ACCOUNTS_SERVICE_URL": "https://a.run.app",
    "SESSION_SERVICE_URL": "https://s.run.app",
    "SPEECH_BENCH": "",
}
BENCH_VALUES = {**VALUES, "SPEECH_BENCH": "enabled"}
BENCH_PATHS = ("/v1/sessions/speech-bench/clips", "/v1/sessions/speech-bench/turns")
DEV_PROJECT = "casestudy-tech-dev-2e03d0"
ENVIRONMENTS = _ROOT / "infra" / "environments"
REAL_TEMPLATE = (_ROOT / "infra" / "gateway.yaml.template").read_text(encoding="utf-8")


def path_operations(document: str, path: str) -> dict[str, str]:
    """Each operation under `path` in a rendered config, mapped to its indented lines."""
    lines = document.splitlines(keepends=True)
    start = lines.index(f"  {path}:\n") + 1
    operations: dict[str, str] = {}
    method = ""
    for line in lines[start:]:
        if not line.startswith("    "):
            break
        if not line.startswith("     "):
            method = line.strip().removesuffix(":")
            operations[method] = ""
        else:
            operations[method] += line
    return operations


def write_environment(directory: Path, **fields: object) -> Path:
    path = directory / "environment.json"
    path.write_text(json.dumps({"projectId": DEV_PROJECT, **fields}), encoding="utf-8")
    return path


def live_json(document: str) -> dict[str, object]:
    encoded = base64.b64encode(document.encode("utf-8")).decode("ascii")
    return {"openapiDocuments": [{"document": {"path": "accounts.yaml", "contents": encoded}}]}


class RenderTest(unittest.TestCase):
    def test_if_block_kept_and_directive_lines_dropped(self) -> None:
        self.assertEqual(
            gateway_config.render(TEMPLATE, VALUES),
            "host: p-1\npaths:\n  /health:\n    address: https://a.run.app\n"
            "  /v1/sessions:\n    address: https://s.run.app\n",
        )

    def test_empty_variable_drops_the_block(self) -> None:
        values = {**VALUES, "SESSION_SERVICE_URL": ""}
        self.assertEqual(
            gateway_config.render(TEMPLATE, values),
            "host: p-1\npaths:\n  /health:\n    address: https://a.run.app\n",
        )

    def test_crlf_template_renders_like_lf(self) -> None:
        crlf = TEMPLATE.replace("\n", "\r\n")
        self.assertEqual(gateway_config.render(crlf, VALUES), gateway_config.render(TEMPLATE, VALUES))

    def test_real_template_renders_completely_both_ways(self) -> None:
        with_session = gateway_config.render(REAL_TEMPLATE, VALUES)
        without = gateway_config.render(REAL_TEMPLATE, {**VALUES, "SESSION_SERVICE_URL": ""})
        for text in (with_session, without):
            self.assertNotIn("${", text)
            self.assertNotIn("%{", text)
        self.assertIn("/v1/sessions/health:", with_session)
        self.assertNotIn("/v1/sessions", without)
        self.assertIn("/v1/scenarios:", with_session)
        self.assertNotIn("/v1/scenarios", without)
        routes = [line.strip() for line in with_session.splitlines() if line.startswith("  /")]
        self.assertFalse([r for r in routes if "grading" in r.lower()], "grading has no route (AD-3)")

    def test_scenario_library_routes_to_the_session_service_like_sessions(self) -> None:
        # #28 R4: an open CORS preflight and a JWT-checked GET, nothing else.
        rendered = gateway_config.render(REAL_TEMPLATE, VALUES)
        operations = path_operations(rendered, "/v1/scenarios")
        self.assertEqual(set(operations), {"options", "get"})
        backend = (
            "      x-google-backend:\n"
            "        address: https://s.run.app\n"
            "        jwt_audience: https://s.run.app\n"
            "        path_translation: APPEND_PATH_TO_ADDRESS\n"
        )
        for method, body in operations.items():
            with self.subTest(method):
                self.assertIn(backend, body)
        self.assertIn("      security: []\n", operations["options"])
        self.assertNotIn("security:", operations["get"], "GET keeps the global firebase JWT check")

    def test_voice_turns_route_to_the_session_service_behind_the_jwt(self) -> None:
        # #219: an open CORS preflight and a JWT-checked POST with the turn deadline.
        rendered = gateway_config.render(REAL_TEMPLATE, VALUES)
        operations = path_operations(rendered, "/v1/sessions/voice-turns")
        self.assertEqual(set(operations), {"options", "post"})
        backend = (
            "      x-google-backend:\n"
            "        address: https://s.run.app\n"
            "        jwt_audience: https://s.run.app\n"
            "        path_translation: APPEND_PATH_TO_ADDRESS\n"
        )
        for method, body in operations.items():
            with self.subTest(method):
                self.assertIn(backend, body)
        self.assertIn("      security: []\n", operations["options"])
        self.assertNotIn("security:", operations["post"], "POST keeps the global firebase JWT check")
        self.assertIn("        deadline: 30.0\n", operations["post"])
        without = gateway_config.render(REAL_TEMPLATE, {**VALUES, "SESSION_SERVICE_URL": ""})
        self.assertNotIn("voice-turns", without)

    def test_unsupported_constructs_fail_closed(self) -> None:
        cases = {
            "unknown variable": "a: ${OTHER}\n",
            "expression interpolation": 'a: ${lower("X")}\n',
            "for directive": "%{ for x in y ~}\n%{ endfor ~}\n",
            "inline directive": 'a: %{ if PROJECT_ID != "" }x%{ endif }\n',
            "escaped interpolation": "a: $${PROJECT_ID}\n",
            "unclosed if": '%{ if SESSION_SERVICE_URL != "" ~}\na: b\n',
            "endif without if": "%{ endif ~}\n",
            "nested if": '%{ if PROJECT_ID != "" ~}\n%{ if PROJECT_ID != "" ~}\n',
            "if on unknown variable": '%{ if OTHER != "" ~}\n%{ endif ~}\n',
        }
        for label, template in cases.items():
            with self.subTest(label), self.assertRaises(gateway_config.TemplateError):
                gateway_config.render(template, VALUES)


class FlowMappingTest(unittest.TestCase):
    """An unquoted comma inside a `{ ... }` value starts a new key, so API Gateway rejects the
    config (staging deploy run 47294428015: "Invalid OpenAPI file" on the bench turn's 200)."""

    def test_no_unquoted_flow_value_holds_a_comma(self) -> None:
        unquoted_value = re.compile(r"(?:description|summary): ([^'\"{}][^{}]*?)s*}")
        for label, values in (("bench off", VALUES), ("bench on", BENCH_VALUES)):
            rendered = gateway_config.render(REAL_TEMPLATE, values)
            for number, line in enumerate(rendered.splitlines(), start=1):
                for value in unquoted_value.findall(line):
                    with self.subTest(label, line=number, value=value):
                        self.assertNotIn(",", value)


class SpeechBenchRoutesTest(unittest.TestCase):
    """#20 T2: the bench paths exist only when an environment turns them on."""

    def test_bench_paths_are_off_by_default(self) -> None:
        for session_url in ("https://s.run.app", ""):
            with self.subTest(session_url=session_url):
                rendered = gateway_config.render(
                    REAL_TEMPLATE, {**VALUES, "SESSION_SERVICE_URL": session_url}
                )
                self.assertNotIn("speech-bench", rendered)
                self.assertNotIn("speechBench", rendered)

    def test_bench_on_adds_exactly_the_two_paths(self) -> None:
        rendered = gateway_config.render(REAL_TEMPLATE, BENCH_VALUES)
        routes = [line.strip() for line in rendered.splitlines() if line.startswith("  /")]
        self.assertEqual([r for r in routes if "speech-bench" in r], [f"{p}:" for p in BENCH_PATHS])
        off = gateway_config.render(REAL_TEMPLATE, VALUES)
        self.assertEqual(rendered.count("operationId"), off.count("operationId") + 4)

    def test_bench_paths_route_to_the_session_service_behind_the_jwt(self) -> None:
        rendered = gateway_config.render(REAL_TEMPLATE, BENCH_VALUES)
        backend = (
            "      x-google-backend:\n"
            "        address: https://s.run.app\n"
            "        jwt_audience: https://s.run.app\n"
            "        path_translation: APPEND_PATH_TO_ADDRESS\n"
        )
        for path in BENCH_PATHS:
            operations = path_operations(rendered, path)
            self.assertEqual(set(operations), {"options", "post"}, path)
            for method, body in operations.items():
                with self.subTest(path=path, method=method):
                    self.assertIn(backend, body)
            self.assertIn("      security: []\n", operations["options"])
            self.assertNotIn("security:", operations["post"], "POST keeps the firebase JWT check")

    def test_only_the_timed_turn_gets_the_longer_deadline(self) -> None:
        rendered = gateway_config.render(REAL_TEMPLATE, BENCH_VALUES)
        turns = path_operations(rendered, "/v1/sessions/speech-bench/turns")
        clips = path_operations(rendered, "/v1/sessions/speech-bench/clips")
        self.assertIn("        deadline: 30.0\n", turns["post"])
        self.assertNotIn("deadline", clips["post"])

    def test_bench_values_need_the_dev_project_and_a_session_url(self) -> None:
        accounts = "https://accounts-x.a.run.app"
        session = "https://session-x.a.run.app"
        values = gateway_config.template_values(DEV_PROJECT, accounts, session, True)
        self.assertEqual(values["SPEECH_BENCH"], "enabled")
        self.assertEqual(
            gateway_config.template_values(DEV_PROJECT, accounts, session)["SPEECH_BENCH"], ""
        )
        for project, session_url in (("casestudy-tech-prod-1", session), (DEV_PROJECT, "")):
            with self.subTest(project=project, session_url=session_url), self.assertRaises(
                gateway_config.TemplateError
            ):
                gateway_config.template_values(project, accounts, session_url, True)

    def test_speech_bench_reads_a_strict_bool_for_the_rendered_project(self) -> None:
        self.assertFalse(gateway_config.speech_bench({"projectId": DEV_PROJECT}, DEV_PROJECT))
        self.assertTrue(
            gateway_config.speech_bench({"projectId": DEV_PROJECT, "speechBench": True}, DEV_PROJECT)
        )
        cases = {
            "string flag": {"projectId": DEV_PROJECT, "speechBench": "true"},
            "number flag": {"projectId": DEV_PROJECT, "speechBench": 1},
            "other project": {"projectId": "casestudy-tech-prod-1", "speechBench": False},
            "no project": {"speechBench": False},
            "not an object": [],
        }
        for label, environment in cases.items():
            with self.subTest(label), self.assertRaises(gateway_config.TemplateError):
                gateway_config.speech_bench(environment, DEV_PROJECT)

    def test_only_the_development_environment_turns_the_bench_on(self) -> None:
        files = sorted(ENVIRONMENTS.glob("*.json"))
        self.assertTrue(files)
        for path in files:
            data = json.loads(path.read_text(encoding="utf-8"))
            with self.subTest(path.name):
                if data.get("speechBench") is True:
                    self.assertEqual(data["projectId"], DEV_PROJECT)
        development = json.loads((ENVIRONMENTS / "development.json").read_text(encoding="utf-8"))
        self.assertIs(development.get("speechBench"), True, "PR-A turns it on; PR-B removes it")


class ValuesTest(unittest.TestCase):
    def test_accepts_cloud_run_urls_and_empty_session(self) -> None:
        values = gateway_config.template_values(
            "casestudy-tech-dev-2e03d0", "https://accounts-447ob3nwoa-uc.a.run.app", ""
        )
        self.assertEqual(values["SESSION_SERVICE_URL"], "")

    def test_rejects_unsafe_values(self) -> None:
        cases = [
            ("casestudy-tech-dev-2e03d0", "https://evil.example.com", ""),
            ("casestudy-tech-dev-2e03d0", "http://accounts-x.a.run.app", ""),
            ("casestudy-tech-dev-2e03d0", "https://accounts-x.a.run.app", "https://x.a.run.app/\n"),
            ("Bad Project", "https://accounts-x.a.run.app", ""),
        ]
        for case in cases:
            with self.subTest(case), self.assertRaises(gateway_config.TemplateError):
                gateway_config.template_values(*case)


class ChangedTest(unittest.TestCase):
    def test_same_content_with_crlf_and_trailing_newline_is_unchanged(self) -> None:
        rendered = "a: 1\nb: 2"
        self.assertFalse(gateway_config.changed(rendered, "a: 1\r\nb: 2\r\n"))

    def test_different_content_is_changed(self) -> None:
        self.assertTrue(gateway_config.changed("a: 1\nb: 2", "a: 1\nb: 3"))
        self.assertTrue(gateway_config.changed("a: 1\n  b: 2", "a: 1\nb: 2"))

    def test_live_document_decodes_the_single_document(self) -> None:
        self.assertEqual(gateway_config.live_document(live_json("x: 1")), "x: 1")

    def test_live_document_rejects_bad_shapes(self) -> None:
        two = live_json("x")
        two["openapiDocuments"] = two["openapiDocuments"] * 2  # type: ignore[operator]
        cases = {
            "no documents key": {},
            "two documents": two,
            "not base64": {"openapiDocuments": [{"document": {"contents": "%%%"}}]},
            "not an object": [],
        }
        for label, data in cases.items():
            with self.subTest(label), self.assertRaises(gateway_config.TemplateError):
                gateway_config.live_document(data)


class MainTest(unittest.TestCase):
    def call(self, *args: str) -> tuple[int, str, str]:
        out, err = io.StringIO(), io.StringIO()
        with redirect_stdout(out), redirect_stderr(err):
            code = gateway_config.main(["gateway_config.py", *args])
        return code, out.getvalue(), err.getvalue()

    def test_render_then_changed_round_trip(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            template, rendered, live = (Path(tmp) / n for n in ("t", "accounts.yaml", "live.json"))
            template.write_text(TEMPLATE, encoding="utf-8")
            code, _, _ = self.call(
                "render", "--template", str(template), "--out", str(rendered),
                "--project-id", "casestudy-tech-dev-2e03d0",
                "--accounts-url", "https://accounts-x.a.run.app",
                "--session-url", "https://session-x.a.run.app",
                "--environment", str(write_environment(Path(tmp))),
            )
            self.assertEqual(code, 0)
            text = rendered.read_text(encoding="utf-8")
            live.write_text(json.dumps(live_json(text.replace("\n", "\r\n"))), encoding="utf-8")
            self.assertEqual(self.call("changed", "--rendered", str(rendered), "--live-json", str(live))[1],
                             "changed=false\n")
            live.write_text(json.dumps(live_json(text + "extra: 1\n")), encoding="utf-8")
            self.assertEqual(self.call("changed", "--rendered", str(rendered), "--live-json", str(live))[1],
                             "changed=true\n")

    def test_render_reads_speech_bench_from_the_environment_file(self) -> None:
        for flag, expected in ((True, True), (False, False), (None, False)):
            with self.subTest(flag=flag), tempfile.TemporaryDirectory() as tmp:
                fields = {} if flag is None else {"speechBench": flag}
                rendered = Path(tmp) / "accounts.yaml"
                template = Path(tmp) / "t"
                template.write_text(REAL_TEMPLATE, encoding="utf-8")
                code, _, _ = self.call(
                    "render", "--template", str(template), "--out", str(rendered),
                    "--project-id", DEV_PROJECT,
                    "--accounts-url", "https://accounts-x.a.run.app",
                    "--session-url", "https://session-x.a.run.app",
                    "--environment", str(write_environment(Path(tmp), **fields)),
                )
                self.assertEqual(code, 0)
                self.assertEqual("speech-bench" in rendered.read_text(encoding="utf-8"), expected)

    def test_environment_for_another_project_fails_without_writing(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            template, rendered = Path(tmp) / "t", Path(tmp) / "out.yaml"
            template.write_text(TEMPLATE, encoding="utf-8")
            environment = Path(tmp) / "environment.json"
            environment.write_text(
                json.dumps({"projectId": "casestudy-tech-prod-1", "speechBench": True}),
                encoding="utf-8",
            )
            code, out, err = self.call(
                "render", "--template", str(template), "--out", str(rendered),
                "--project-id", DEV_PROJECT,
                "--accounts-url", "https://accounts-x.a.run.app",
                "--session-url", "https://session-x.a.run.app",
                "--environment", str(environment),
            )
            self.assertEqual((code, out), (1, ""))
            self.assertIn("another project", err)
            self.assertFalse(rendered.exists())

    def test_bad_value_fails_without_writing(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            template, rendered = Path(tmp) / "t", Path(tmp) / "out.yaml"
            template.write_text(TEMPLATE, encoding="utf-8")
            code, out, err = self.call(
                "render", "--template", str(template), "--out", str(rendered),
                "--project-id", "casestudy-tech-dev-2e03d0",
                "--accounts-url", "https://evil.example.com", "--session-url", "",
                "--environment", str(write_environment(Path(tmp))),
            )
            self.assertEqual((code, out), (1, ""))
            self.assertIn("accounts URL", err)
            self.assertFalse(rendered.exists())


if __name__ == "__main__":
    unittest.main()
