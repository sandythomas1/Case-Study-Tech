# Gemini Enterprise Agent Platform governance: models, region and zero-retention settings

> **Name.** Google renamed Vertex AI to Gemini Enterprise Agent Platform (Google Cloud Next, April
> 2026). The API host (`aiplatform.googleapis.com`), the `aiplatform.*` IAM permissions and Google's
> older `vertex-ai/...` documentation URLs keep the old name. The repo renamed its own identifiers on
> 2026-11-25 (owner decision: "Everything, incl. cloud IDs"); see "Rename, 2026-11-25" below.

**Status:** Draft, 2026-11-22, #65. The models are approved by the owner. Settings 1, 2, 3, 7 and 8
are verified on the live development project (2026-11-23 UTC). An agent ran the first steps under a recorded one-off AG-9 exception
(`ag9-one-off-exceptions.md`); the owner ran the `us` apply and the final `check`.

> **Synthetic data only (PA-3).** Written zero-retention terms for Agent Platform are not confirmed
> (`provider-zero-retention.md`, row "Agent Platform Gemini", **Pending**). Until that row says
> **Confirmed**, no real student data or session content goes to Agent Platform, in any environment. If the
> terms are still missing at the release gate, the release is held (CD-2).

**Rules this record applies:** RC-05, DD-04, OQ-02 · settles OD-2 · POLICY DAT-4, DAT-5 · plan PA-3,
CD-2, CD-5, AG-3, AG-7, AG-9.

**Sources:** Google's model-versions and lifecycle, data-residency, zero-data-retention and
abuse-monitoring pages, read on 2026-11-22. Google's Agent Platform locations, data-residency and
request-response logging pages, read on 2026-11-23. Vendor pages change without notice, so re-read them
before a model or region changes.

## Models (OD-2)

| Use | Model ID | Released | Retires no earlier than | Pinned in |
|---|---|---|---|---|
| Personas (session service) | `gemini-3.8-flash` | 2026-09-02 (GA) | 2027-09-02 | `infra/session-grading/main.tf`, `local.agent_platform.persona_model` → `CST_PERSONA_MODEL` |
| Tuned persona (session service, #218) | None yet | n/a | n/a | `local.agent_platform.tuned_persona_endpoint` → `CST_PERSONA_TUNED_ENDPOINT`. Empty until the owner decides in #297 |
| Conduct classifier (session service, #33) | `gemini-3.8-flash`, the persona model | 2026-09-02 (GA) | 2027-09-02 | The persona pin, `CST_PERSONA_MODEL`. Its own versioned prompt, `services/session/cst_session/conduct/prompts/` |
| Grader (grading service) | `gemini-4-argon` | 2026-10-13 (GA) | 2027-10-13 | `local.agent_platform.grader_model` → `CST_GRADER_MODEL` |
| Calibration-set drafting (CD-5) | Anthropic Claude family | n/a | n/a | Not deployed here. Chosen by #47. |

- Google's model-versions page (read 2026-11-22) lists both as GA model IDs with fixed release and
  retirement dates, not `-preview` or `-latest` aliases. Re-check that page before relying on it. Before either retirement date, a new owner decision picks the replacement
  and this record is updated.
- Neither model is an SST §34 Frontier model. That list (Gemini 4 Carbon, Gemini 4 Carbon for cyber,
  Gemini 4 Argon Cyber Permissive) logs prompts for up to 30 days and is rejected for session content.
  `gemini-4-argon` is the plain Argon model, not the Cyber Permissive variant.
- **CD-5:** the calibration-drafting family (Anthropic Claude) differs from the grader's family
  (Gemini), so the grader isn't calibrated on its own family's writing.
- **DAT-5:** Anthropic is a new processor. The owner approved it on 2026-11-22 **for synthetic
  transcripts only**. It never receives student data or session content. Its Pending row in
  `provider-zero-retention.md` is the ARCHITECTURE §8 record: #47 fills in the access path and terms
  before the first call. Any other use needs a new owner decision.
- **Conduct classifier (#33).** On 2026-12-10 the owner approved this use with "1A": a model call on
  the session service's existing persona model and pin, with its own versioned prompt. Code rules
  (POLICY SAF-1 to SAF-3) decide the action, and the #48 conduct cases run live
  (`uv run pytest -m live`) before each release. The processor, region and zero-retention settings
  1–8 stay the same, and the synthetic-data-only rule above applies.
- **Conduct classifier, implementation choices (#33, Lead, not owner decisions).**
  - The request turns the four harm-category filters `OFF` on this call only, because a classifier
    must read the abuse it judges. With the default filters the worst turns fail closed instead of
    ending the session. The response schema allows only the verdict's fixed values (category,
    confidence, directed at the client, quoted), so no generated text comes back.
  - Thinking is capped at `thinkingLevel: LOW`.
  - If the first request is slow or fails, one identical second request goes out, so a turn makes at
    most two calls.
  - The check has 8 s of the 20 s turn, and the persona has 12 s (owner, 2026-12-10, "Both").
  - A failed check is retryable (503 `conduct_unavailable`), and the turn never reaches the persona
    unchecked. **Different for spoken turns (owner, 2027-01-01, #178; built in #287):** the check and the
    persona start together, and the reply is held until the check clears it. If it objects or fails, the persona
    call is stopped and the reply is dropped unseen (`voice-latency.md`).
  - Settings 4–6 are covered by the adapter's request-shape tests. The persona request keeps the
    default filters.
- **Persona request, implementation choices (#265, Lead, not owner decisions).** Thinking is capped
  at `thinkingLevel: LOW` and the output cap is 1024 tokens (was 400 with the default level, which
  let thinking use up the cap and cut replies mid-sentence). A reply that still stops at the cap is
  shown up to its last complete sentence, or fails as a retryable `bad_reply` if it has none. Same
  model, pin, region, prompts and filters.

- **A tuned persona is approved in direction only (#218).** On 2027-01-01 the owner chose "Tune Gemini instead": a version
  of the pinned persona model, tuned on made-up dialogues, in development only and off by default. Nothing is drafted
  until the owner approves the plan, and nothing is trained until SDD §2.3 and DD-01 change. It has its own pin, which is empty (#296). The conduct
  classifier and the grader stay on the untuned models (`persona-fine-tuning.md`).
  - **Known risk:** the setting holds a number, and a number can name any endpoint in the development project. The
    service's role can call them all. So before a tuned persona is switched on, the owner approves the exact number, and
    `check` must show that its endpoint logs nothing (#297). Today `check` covers only the two Google models.

The pins are Terraform `locals`, not variables. No tfvars file or `-var` flag can change a pin or the
region at apply time. One variable, `persona_backend`, chooses between two pins, the prompted persona and the
tuned one. It is refused while the tuned pin is empty. A change to a pin needs a reviewed diff, a new owner decision and an update to this
record. `infra/session-grading/tests/agent_platform_governance.tftest.hcl` fails the plan check if the pins
drift from this table or name a Frontier or cyber model.

## Region

- **Pinned:** the `us` multi-region, location `us`, endpoint `https://aiplatform.us.rep.googleapis.com`.
  Google's locations page says multi-region calls must use this `.rep.` host. Never `global`, which
  may route a request outside the US (ARCHITECTURE §6).
- **Why not `us-central1`:** the model pages list pay-as-you-go serving for both models only on
  `global`, `us` and `eu`. The probe confirmed it. On 2026-11-23 `us-central1` returned HTTP 404 for
  both models, and `us` returned HTTP 200 for both ("Region probe" below). So the owner's fallback
  applies: "Probe, then fall back to us (Recommended)" (2026-11-22). ARCHITECTURE §6 records the
  exception.
- **Residency:** ML processing for the pinned models stays in the US multi-region, per Google's
  data-residency table. Google's data-residency page lists both `gemini-3.8-flash` and `gemini-4-argon` with
  "Yes" under "US multi-region". The page says "Checkmarks in the following tables indicate the
  geographic boundary where ML processing occurs". By contrast, `global` requests "may be processed in
  any Google Cloud location around the world". The locations page warns that "Endpoints don't
  guarantee data residency or in-region ML processing", so the per-model table is Google's documented
  processing boundary, not the endpoint. It is a documentation table, not a contractual data-location
  commitment, and it says nothing about where abuse-monitoring logs are kept while that exemption is
  pending (#115). Re-read the table before a model changes.
- This closes open item 3 in `provider-zero-retention.md`.

## Zero-retention settings 1–8

These are settings 1–8 from `provider-zero-retention.md` "Required settings". #65 owns them; #115 owns
settings 9–12 and the support case (owner decision, 2026-11-22). Changing the live project is owner
work, like a deploy (AG-9): the owner runs each command and pastes its output into the evidence column.
The 2026-11-23 run was done by an agent under a recorded one-off exception (`ag9-one-off-exceptions.md`).
All times are UTC.
"Config test" means `terraform test` with a mocked provider. It proves the configuration, not the live
project, so the owner's real `terraform plan` and `apply` output is the evidence for the live state.

| # | Setting | How it is applied | Verification | Evidence |
|---|---|---|---|---|
| 1 | Implicit caching off, project-wide (both tiers) | No Terraform resource exists, so the owner runs `python infra/session-grading/agent_platform_governance.py disable-cache` (PATCH the documented `https://aiplatform.googleapis.com/v1/projects/<PROJECT_ID>/cacheConfig` with `disableCache: true`, then GET it back) | `agent_platform_governance.py check` prints `PASS setting 1` only when the GET shows `disableCache: true` | **PASS.** `disable-cache` 2026-11-23T03:24:06Z: `PATCH cacheConfig: HTTP 200`, then `disableCache: true`. `check` 03:24:08Z and 03:28:43Z: `PASS setting 1`. |
| 2 | Request-response logging stays off | Off by default: Google says logging "is disabled by default until you configure a `PublisherModelConfig` resource", one per model and location. Turning it on takes `aiplatform.endpoints.setPublisherModelConfig` (Google's request-response logging page says to restrict it). `cstAgentPlatformInvoke` holds only `aiplatform.endpoints.predict`, so neither service can turn it on | Terraform test `agent_platform_role_is_inference_only`; `agent_platform_governance.py check` reads `fetchPublisherModelConfig` for each pinned model on `us` and prints `PASS setting 2` on `enabled: false`, or on HTTP 404 (never configured) only when a control read of the same model on the same host and API version returns HTTP 200. A wrong host, version or model ID also returns 404, so a 404 alone proves nothing. Plus a dated Logs Explorer search: no console screen shows this setting (Google: base models are configured "by using the REST API or Python SDK"), so the console evidence is the Admin Activity audit log, which is always on and kept 400 days | **PASS.** Owner's `check` 2026-11-23T03:58:50Z: `PASS setting 2` for `gemini-3.8-flash` and `gemini-4-argon`, each "HTTP 404, never configured (off by default); model read HTTP 200". The earlier 03:28:43Z 404s had no control read and are not counted. Logs Explorer, 2026-11-23 ~04:07Z, last 400 days: `protoPayload.methodName:"SetPublisherModelConfig"` returned **0 results**; the control search `protoPayload.methodName:"CacheConfig"` in the same window returned 1, the setting 1 `UpdateCacheConfig` call at 03:24:06Z. Screenshots kept outside the repo. |
| 3 | No explicit context caches | `cstAgentPlatformInvoke` has no `aiplatform.cachedContents.create` | Terraform test `agent_platform_role_is_inference_only`; `agent_platform_governance.py check` prints `PASS setting 3` when the `us` list is empty | **PASS.** 0 caches on `us-central1` (03:24:08Z) and on `us` (03:28:43Z). Config test passes. |
| 4 | No Grounding with Google Search or Maps | Code rule: no request includes a `googleSearch` or `googleMaps` tool | Repo search, 2026-11-22: no application code calls Agent Platform yet. The persona harness (#67) and the grader (#35) must each ship a test that fails if a request carries a grounding tool. | Search clean (2026-11-22). Tests due with #67 and #35; tracked by a comment on each (owner decision, 2026-11-22). |
| 5 | `store=false` on any Interactions API call | Code rule | Same repo search. Any caller of the Interactions API must ship a test that every request sets `store=false`. | Search clean (2026-11-22). No caller planned. |
| 6 | Live API session resumption stays off | Code rule | Same repo search. A Live API caller must ship a test that no session sets `sessionResumption`. | Search clean (2026-11-22). No caller planned. |
| 7 | `us` multi-region endpoint, never `global` | `local.agent_platform.location = "us"` → `CST_AGENT_PLATFORM_LOCATION` on both services | Terraform tests `agent_platform_pins_match_the_governance_record` and `each_service_gets_only_its_own_model`; `agent_platform_governance.py probe` | Probe: `us-central1` HTTP 404 for both (03:24:10Z); `us` HTTP 200 for both (03:28:46Z). Config tests pass. **PASS.** The owner applied the saved `us` plan on 2026-11-23, before the 03:58:50Z `check` (the apply output has no timestamp): `0 added, 2 changed, 0 destroyed`, `CST_AGENT_PLATFORM_LOCATION` on the grading and session services only. The plan after it: `No changes`. |
| 8 | No batch prediction for session content | `cstAgentPlatformInvoke` has no `aiplatform.batchPredictionJobs.create` | Terraform test `agent_platform_role_is_inference_only` | **PASS.** Config test passes. Live apply 2026-11-23T03:23:50Z: `0 added, 2 changed, 0 destroyed`, env vars only, IAM unchanged. The plan after it: `No changes`. |

**Abuse-monitoring logging exemption.** It can't be set by us: it depends on the agreement
(`provider-zero-retention.md`, "What counts as written terms"). #115 owns the support case that asks for
it. Until it is granted, or the account is shown to be on a Master Agreement, the Agent Platform row stays
**Pending**, and so does the synthetic-data-only rule above.

### Region probe

`python infra/session-grading/agent_platform_governance.py probe` sends one fixed synthetic prompt ("Reply with
the single word OK.", 8 output tokens) to each pinned model on the pinned location. It prints only the
HTTP status, never a response. Allowed under PA-3 because the prompt is synthetic.

| When (UTC) | Location | `gemini-3.8-flash` | `gemini-4-argon` |
|---|---|---|---|
| 2026-11-23T03:24:10Z | `us-central1` | FAIL, HTTP 404 | FAIL, HTTP 404 |
| 2026-11-23T03:24:50Z | `us` (same prompt, ad hoc call before the script changed) | HTTP 200 | HTTP 200 |
| 2026-11-23T03:28:46Z | `us` (`probe`, after the change) | PASS, HTTP 200 | PASS, HTTP 200 |

Both models answer on `us` under their exact IDs, so the 404 was about the location, not the model
ID.

## How the owner applies and verifies (AG-9)

From the repo root, signed in with `gcloud auth login` as an account with `roles/aiplatform.admin` on
`casestudy-tech-dev-2e03d0`:

1. `terraform -chdir=infra/session-grading plan`, then `apply`, only if the plan changes nothing but
   Agent Platform env vars on the session and grading services. The next run is the pending `us` change: one
   value, `CST_AGENT_PLATFORM_LOCATION` from `us-central1` to `us`, on each of the two services
   (`0 added, 2 changed, 0 destroyed`).
2. `python infra/session-grading/agent_platform_governance.py disable-cache` (once per project; already done on
   development)
3. `python infra/session-grading/agent_platform_governance.py check` (settings 1, 2 and 3)
4. `python infra/session-grading/agent_platform_governance.py probe`
5. In Logs Explorer, search the last 400 days for `protoPayload.methodName:"SetPublisherModelConfig"`
   (expect 0 results) and, as the control, `protoPayload.methodName:"CacheConfig"` (expect the
   setting 1 call). Save dated screenshots outside the repo (setting 2).
6. Paste each output with its UTC time into the Evidence column.

Re-run `check` whenever the project's Agent Platform configuration changes and before the release gate (#70).

## Rename, 2026-11-25

The owner chose to rename every repo identifier, including two live cloud IDs. Nothing changes until
the owner applies `infra/session-grading` (AG-9):

| Was | Now | What the apply does |
|---|---|---|
| Custom role `cstVertexInvoke` | `cstAgentPlatformInvoke` | Replaces the role and both `cst-session` and `cst-grading` bindings. The permission stays `aiplatform.endpoints.predict` only. Google keeps the old role soft-deleted for 7 days and reserves its ID for 37 |
| Env var `CST_VERTEX_LOCATION` | `CST_AGENT_PLATFORM_LOCATION` | Updates the env var on both services (new revisions; the value stays `us`) |
| `vertex_governance.py`, `local.vertex`, Terraform addresses | `agent_platform_governance.py`, `local.agent_platform`, `moved` blocks | Nothing in the cloud |

Expected plan: the role and the two IAM members are replaced, both services are updated in place, and
nothing else changes. Between the old binding's removal and the new one's creation, neither service can
call a model. Both still run the `hello` placeholder, so nothing is lost. After the apply, re-run
`python infra/session-grading/agent_platform_governance.py check` and the runbook's step 10 IAM check.
Settings 3 and 8 rest on the role's permission list, which the Terraform test still checks.

## Terms

- **Written terms:** Pending. `provider-zero-retention.md` holds the status; #115 holds the support case
  and the final verdict.
- **Where signed terms are stored:** outside the repo. None exist yet. When the first one arrives, the
  owner records its location here and in `provider-zero-retention.md`, never the document itself.
- Nothing in this repo is a signed vendor document, credential or key. The script uses the owner's
  gcloud session, keeps the access token in memory and never prints it.

## Owner decisions

All on 2026-11-22, verbatim answers. The scope answer is in #65's first progress comment; the model and
region answers are in comment 7090369227, and the last two are in the PR progress comment.

- **Scope:** "#65 owns Vertex 1–8 (Recommended)". #65 owns the model choice, region, IAM, governance
  record and settings 1–8. #115 keeps the support case, settings 9–12 and the final verdicts.
- **Persona model:** "gemini-3.8-flash (Recommended)".
- **Grader model:** "gemini-4-argon (Recommended)".
- **Calibration-drafting family (CD-5):** "Anthropic Claude (Recommended)". Synthetic transcripts only.
- **Region:** "Probe, then fall back to us (Recommended)".
- **Anthropic record:** "Add a Pending row now (Recommended)". The Pending row is in
  `provider-zero-retention.md`.
- **Settings 4–6 tests:** "Comment on #35, no AC change (Recommended)". Comments on #67 and #35, no
  acceptance-criteria change.
- **Apply run:** "Authorize me, one-off (Recommended)". An agent ran the owner steps on the
  development project only, and applied the saved plan only because it changed nothing but the two
  services' env vars. Every call it made is listed in `ag9-one-off-exceptions.md`. It doesn't carry
  forward.
- **Second apply (the `us` change):** "Apply it, same limits (Recommended)". The tool permission prompt
  blocked the agent's command, so nothing was applied. On the policy review's escalation the owner
  then chose "You run it, I record (Recommended)": the owner runs the apply and the agent records it.
- **Setting 2 evidence:** "Add control read + console check (Recommended)". `check` counts a 404 only
  after a successful control read, and the owner adds one dated console screenshot.
- **Setting 2 console evidence:** no console screen shows request-response logging for base models,
  so the owner chose "Audit log search (Recommended)": a dated Logs Explorer search for any
  `SetPublisherModelConfig` call, with a control search that must find a known call.

On 2026-12-10 (#33, issuecomment-7605964508):

- **Conduct classifier:** "1A, hold the merge until the classifier lands". The persona model, with its
  own versioned conduct prompt. #33 merges only with the classifier included.
