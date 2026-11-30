#!/usr/bin/env bash
# Proves the #67 Linux CI fix: run the session suite on Linux (WSL) with the fix,
# then the Windows-kill tests on plain dev as the control. Throwaway copy in /tmp.
#
#   wsl -d Ubuntu-22.04 -- bash specs/067-persona-harness/linux-check.sh /mnt/c/<repo path>
set -euo pipefail

repo="$1"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
uv="$HOME/.local/bin/uv"
export PYTHONDONTWRITEBYTECODE=1

git clone -q --branch dev "$repo" "$work/repo"
cp "$repo/services/session/harness/run.py" "$work/repo/services/session/harness/run.py"
cp "$repo/services/session/tests/test_harness_security.py" "$work/repo/services/session/tests/"
cd "$work/repo/services/session"
"$uv" sync -q --frozen --python 3.12
pytest=("$uv" run -q pytest -p no:cacheprovider)

echo "# Linux $(uname -r | cut -d- -f1), Python $("$uv" run -q python -c 'import platform; print(platform.python_version())')"
echo "# with the fix: Windows kill-path tests"
"${pytest[@]}" -v -k on_windows tests/test_harness_security.py 2>&1 | grep -E 'PASSED|FAILED' | sed -E 's/^tests\/test_harness_security.py:://; s/ +\[ *[0-9]+%\]//'
echo "# with the fix: whole session suite"
"${pytest[@]}" -q 2>&1 | tail -1
git -C "$work/repo" checkout -q -- .
echo "# control: dev without the fix"
"${pytest[@]}" -q -k on_windows tests/test_harness_security.py 2>&1 | grep -E '^FAILED|passed|failed' | sed -E 's/^FAILED tests\/test_harness_security.py::/FAILED /' || true
