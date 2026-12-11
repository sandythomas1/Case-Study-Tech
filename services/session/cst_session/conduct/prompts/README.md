# Conduct classifier prompt

`conduct.txt` is the system instruction for the conduct safeguard's classifier (#33, POLICY SAF-1 to
SAF-3). The model reads one student turn, with a few earlier turns as context, and returns only a fixed
JSON verdict: category, confidence, directed at the client and quoted. Rules in code
(`cst_session/conduct/policy.py`) decide the action. Owner decision 1A (2026-12-10): it runs on the
pinned persona model with its own versioned prompt.

- `cst_session/conduct/prompt.py` loads it once at startup with the same rules as the persona prompts:
  exactly `conduct.txt`, UTF-8, not blank, at most 3,000 characters, no control or format characters
  except tab and newline.
- `manifest.toml` records its `version` (`MAJOR.MINOR.PATCH`) and `sha256`, computed as for the persona
  prompts. A prompt whose text doesn't match its digest stops the service.
- The prompt is written from POLICY, never from the #48 acceptance cases. Don't copy a case's wording
  into it: the live gate must test how the classifier generalizes (POLICY AGT-2).
- Nothing writes these files, and no API or screen can change the prompt.

## Changing the prompt

1. Edit `conduct.txt`. Use LF line endings and straight quotes.
2. Bump its `version` in `manifest.toml`: MAJOR for a change to what a label means, MINOR for a new
   clarification, PATCH for wording that changes no label.
3. Update its `sha256` in `manifest.toml`.
4. Run the live conduct cases (`uv run pytest -m live tests/live/test_live_conduct.py` from
   `services/session`) and paste the pass/fail lines (case ids only) into the PR.
5. The change merges only after the owner's review.
