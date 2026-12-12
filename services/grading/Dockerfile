# Grading service image (#68). Build from the repository root:
#   docker build -f services/grading/Dockerfile .
# The context is the repo root because grading reuses the #66 handoff and #27
# scenario packages from services/session, the #21/#59 checkers in scripts/ci
# and the rubric. Dockerfile.dockerignore (next to this file) allowlists exactly
# the paths copied below; tests/test_image_contents.py rebuilds this layout and
# imports the app from it.

FROM python:3.12-slim AS deps
ENV UV_PROJECT_ENVIRONMENT=/venv \
    UV_PYTHON=/usr/local/bin/python3.12 \
    UV_PYTHON_DOWNLOADS=never \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy
RUN pip install --no-cache-dir uv==0.12.5
WORKDIR /build
COPY services/grading/pyproject.toml services/grading/uv.lock ./
# Exact versions and hashes from uv.lock; no dev tools.
RUN uv sync --frozen --no-dev --no-install-project

FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH=/venv/bin:$PATH \
    PYTHONPATH=/app/services/grading:/app/services/session:/app/scripts/ci
RUN useradd --uid 10001 --no-create-home --shell /usr/sbin/nologin appuser
COPY --from=deps /venv /venv
WORKDIR /app
COPY services/grading/cst_grading services/grading/cst_grading
# Only the session modules grading imports: the #66 handoff contract, the #27
# scenario catalogue and configs, the content-free logger the handoff uses and
# the ADC token seam. No persona prompts, routes or cloud clients.
COPY services/session/cst_session/__init__.py services/session/cst_session/content_free_log.py services/session/cst_session/gcp_auth.py services/session/cst_session/
COPY services/session/cst_session/handoff services/session/cst_session/handoff
COPY services/session/cst_session/scenarios/__init__.py services/session/cst_session/scenarios/catalogue.py services/session/cst_session/scenarios/
COPY services/session/cst_session/scenarios/configs services/session/cst_session/scenarios/configs
COPY scripts/ci/check_anchor_spec.py scripts/ci/check_report_contract.py scripts/ci/
COPY rubric/anchor-spec.v1.json rubric/
USER 10001
EXPOSE 8080
CMD ["uvicorn", "cst_grading.main:app_factory", "--factory", "--host", "0.0.0.0", "--port", "8080", "--no-access-log"]
