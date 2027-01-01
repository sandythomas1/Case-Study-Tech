# Base pinned by digest (#120): the multi-arch index for python:3.12-slim (3.12.16-slim-trixie) as
# of 2026-12-20, the same as services/accounts. The tag stays so Dependabot can move both together.
FROM python:3.12-slim@sha256:d348349087e79cfc52b4a3eda389c62ff9cee8f71f01cafb9e0f4e3e7eb70c14
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && useradd --uid 10001 --create-home appuser
COPY cst_session ./cst_session
USER 10001
EXPOSE 8080
CMD ["uvicorn", "cst_session.main:app_factory", "--factory", "--host", "0.0.0.0", "--port", "8080", "--no-access-log"]
