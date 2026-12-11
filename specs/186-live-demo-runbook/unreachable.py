"""AC3 evidence for #186: run the real pre-flight with one dependency made unreachable.

    python specs/186-live-demo-runbook/unreachable.py gateway   # accounts + session unreachable
    python specs/186-live-demo-runbook/unreachable.py gemini    # Agent Platform unreachable

It points one host of `scripts/demo_preflight.py` at a closed port on 127.0.0.1, so each failing
check takes the script's real network path and gets no answer. The gemini case uses a fake token,
so no real credential is involved. Nothing else changes: the same checks, messages and exit code.
"""

from __future__ import annotations

import importlib.util
import socket
import sys
from pathlib import Path

_SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "demo_preflight.py"


def closed_port_url() -> str:
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    return f"http://127.0.0.1:{port}"


def main(target: str) -> int:
    spec = importlib.util.spec_from_file_location("demo_preflight", _SCRIPT)
    assert spec is not None and spec.loader is not None
    preflight = importlib.util.module_from_spec(spec)
    sys.modules["demo_preflight"] = preflight  # dataclasses look the module up while loading
    spec.loader.exec_module(preflight)
    token_source = preflight.gcloud_access_token
    if target == "gateway":
        preflight.GATEWAY_URL = closed_port_url()
    elif target == "gemini":
        preflight.AGENT_PLATFORM_HOST = closed_port_url()
        token_source = lambda: "fake-token-for-the-ac3-demo"  # noqa: E731
    else:
        raise SystemExit("usage: unreachable.py gateway|gemini")
    print(f"(override: {target} -> a closed port on 127.0.0.1)")  # noqa: T201 (a CLI)
    code: int = preflight.preflight(token_source=token_source, attempts=2, wait_seconds=1)
    return code


if __name__ == "__main__":
    sys.exit(main(sys.argv[1] if len(sys.argv) == 2 else ""))
