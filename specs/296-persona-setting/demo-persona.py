"""Shows what the persona setting changes (#296).

The real service settings, startup checks and request code run here. A fake
transport catches each request, so nothing is sent, and every line is made up.

Run from ``services/session``:

    PYTHONPATH=. uv run --frozen python ../../specs/296-persona-setting/demo-persona.py SCENE
"""

import sys

import pytest
from tests.test_persona_backend import ENV, TUNED, built, requests_of_a_turn

ROLLED_BACK = {**TUNED, "CST_PERSONA_BACKEND": "prompted"}


def short(url: str) -> str:
    return url.partition("/locations/")[2]


def requests() -> None:
    patch = pytest.MonkeyPatch()
    before = requests_of_a_turn(patch, {}, spoken=True)
    tuned = requests_of_a_turn(patch, TUNED, spoken=True)
    back = requests_of_a_turn(patch, ROLLED_BACK, spoken=True)
    for name, sent in (("not set", before), ("tuned", tuned), ("set back", back)):
        print(f"{name:<10} persona        -> {short(sent['persona'].url)}")
        print(f"{'':<10} conduct check  -> {short(sent['conduct'].url)}")
    same_body = before["persona"].body == tuned["persona"].body
    print(f"same persona request body, tuned or not: {same_body}")
    print(f"every request after setting it back is the same as before: {back == before}")
    assert same_body and back == before and tuned["conduct"] == before["conduct"]


def refused() -> None:
    cases = {
        "no endpoint": {"CST_PERSONA_BACKEND": "tuned"},
        "another region": {**TUNED, "CST_PERSONA_TUNED_ENDPOINT": "locations/global/endpoints/1"},
        "another project": {**TUNED, "CST_PROJECT_ID": "cst-synthetic-01"},
    }
    for name, extra in cases.items():
        with pytest.MonkeyPatch.context() as patch:
            for setting in (*ENV, *TUNED):
                patch.delenv(setting, raising=False)
            try:
                built(patch, extra)
            except ValueError as error:
                print(f"{name:<16} refused: {error}")
            else:
                raise SystemExit(f"{name} was accepted")


if __name__ == "__main__":
    {"requests": requests, "refused": refused}[sys.argv[1]]()
