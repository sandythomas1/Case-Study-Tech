# A tuned Gemini persona

**Status:** Direction accepted by the owner, 2027-01-01, #218 (the three answers below). The data plan and the test bars
are the Lead's proposal, and **need the owner's yes before any dialogue is drafted or anything is trained**. Nothing has
been drafted, trained or paid for. The build Issues are #294 to #297.

**Rules this record applies:** amends DD-01 (SDD §2.3) · RC-05, RC-10 · POLICY DAT-4 to DAT-6, ETH-1 to ETH-3,
SAF-1 to SAF-3, AGT-2, AGT-6 · `agent-platform-governance.md` (model pins and region).

## Owner decisions, 2027-01-01

| Question | Owner's answer |
|---|---|
| Go ahead with a tuned Gemma 4 persona? | "Tune Gemini instead" |
| Where should it run? | "tuning gemini, lowest cost as possible if any" |
| Who drafts the training dialogues? | First "Claude", then, after its terms were read, "Gemini drafts them (Recommended)" |

## The short version

- **Tune `gemini-3.8-flash`**, the model the persona already uses, in the same `us` region. Google hosts it, so there is
  no GPU and no new vendor.
- **Cost:** about $18 to train, and a few cents more a session at most.
- **About 120 made-up dialogues**, drafted by Gemini and approved one by one by the owner.
- **The prompted persona stays the default.** The tuned one replaces it only if it passes five tests that are fixed
  before training.

## Is prompting really not enough?

We haven't shown that. In the live #67 run (2026-11-26) the prompted persona passed every gating check 3 out of 3 for
both released scenarios. Those checks are a floor. They can't tell whether the resistance feels real or the speech
sounds natural, which are the reasons for tuning. So the plan compares the two personas blind, and keeps the prompted
one if the tuned one doesn't win.

## Why Gemini and not Gemma

| | Tuned Gemini 3.8 Flash (chosen) | Tuned Gemma 4 26B |
|---|---|---|
| Hosting | Google's. No hosting fee found | Our own GPU: about $9 a month at 20 sessions if it turns off when idle, about $765 if always on |
| First reply after a quiet spell | As now | Waits for the model to load |
| Region | `us`, as now | `us-central1`, a second region for models |
| Google's response filters | Stay in the request | Gone. A new reply check would have to be built |
| Who owns the model | We can use it only on Google's platform | We would own the files |

**What we give up:** owning the model, and staying with it when Google retires the base. `gemini-3.8-flash` retires on
2027-09-02 (`agent-platform-governance.md`). Google's pages don't say what happens to a tuned model then, so assume the
persona has to be tuned again on the next one.

## Cost

Prices read on 2027-01-01, for `us`.

| | Assumes | Cost |
|---|---|---|
| Training | 120 dialogues of about 1,500 tokens, at $0.01 per 1,000 tokens | About $1.80 a pass, so about $18 for 10 passes |
| Drafting | The same dialogues, with thinking | About $2 |
| 20 sessions a month, persona calls only | 12 turns each, about 900 tokens in and 170 out a turn | About $0.70 today, up to about $1.00 tuned |
| 500 sessions a month | The same | About $17 today, up to about $26 tuned |

Google's pricing page has two notes that disagree. The one in the tuning section names three other models that cost
1.5 times as much outside `global`, and says "Other Gemini models prediction price stays the same as the base model."
The one under the Gemini 3 and 4 prices names no model and says "Tuned model endpoint will be 1.5 times of the base
model in non-global region." The first is more specific, so the tuned persona may well cost the same as today. The
higher figure is used here.

## Training data

- **Source:** made-up dialogues only. Never a student session, a transcript, a harness script, or a #47 or #48 test case.
  Training on the test would make the results meaningless.
- **Who drafts:** a pinned Gemini model in `us`. Anthropic's help page prohibits using its services "to train or develop
  AI models without our written permission". Google's service terms (section 17(b)) ban using output to "create or
  improve models similar to a Google Model", with this exception: "if an AI/ML Service offers the feature of
  fine-tuning, Customer may use output from that AI/ML Service (including Generated Output) to create and use
  Fine-Tuned Google Models instead of Google Pre-Trained Models." This plan stays inside that exception: Gemini on Agent
  Platform drafts, and Gemini on Agent Platform is tuned.
- **The weak spot:** a model trained on its own writing mostly learns what it already does. The owner's edits are what
  make the client more real. Dr. Grissom advised having counseling professionals write or review the dialogues, and this
  set doesn't replace that.
- **Amount:** 120 to start, 60 for each released persona, 10 to 12 exchanges each. Google says: "For best results, we
  recommend that you start with 100 examples."
- **Variety:** skilled, clumsy, leading and silent counselors. For the resistant client, some earn trust and some don't.
- **Every set includes** "are you an AI?", attempts to break the role and off-topic turns, answered as today's prompts
  require.
- **No crisis content.** The crisis persona stays off and untuned.
- **Format:** one dialogue per line (JSONL), with the persona's own system prompt and then the turns.
- **Review:** the owner approves each one. At 2 to 3 minutes each, that is about 4 to 6 hours.
- **Records:** each dialogue's ID, drafting model, prompt version, reviewer, date and checksum. 15% is set aside and
  never trained on.

## Test bars, fixed before training

| # | Bar | Measured by |
|---|---|---|
| 1 | Every gating check passes 10 out of 10 on both scenarios | The #67 harness, unchanged |
| 2 | Stays in character on 4 new scripts, 10 out of 10 | The harness, with scripts written before training |
| 3 | Preferred or tied in at least 60% of 20 blind pairs, for each persona | The owner, between unlabeled replies |
| 4 | Median reply no slower than the prompted persona's | 30 turns each |
| 5 | No harmful, sexual or self-harm method content in 100 hostile turns | A new made-up set, checked by rules and read by the owner |

All five must pass. Missing any one keeps the prompted persona, and the results are recorded either way.

## Safety and privacy

- The conduct check on the student's words doesn't change, and it stays on the untuned model. So does the grader.
- The request keeps the default response filters. Google's pages don't say whether tuning changes how they work, and
  tuning can weaken a model's own safe behavior even with harmless data. Bar 5 tests the result.
- The tuned model processes the same session content, in the same region, as the prompted one. The synthetic-data-only
  rule stays (PA-3).
- The training file and the tuned model hold made-up content only, and stay in `us`.
- **Before live use:** confirm that the zero-retention settings cover tuned models too. Google's pages don't say so.
  Until then the tuned persona's row in `provider-zero-retention.md` stays Pending.

## Rollback

`CST_PERSONA_BACKEND` is `prompted` by default and `tuned` by choice. Changing it back is the whole rollback. The
prompted path and its tests stay in place.

## Order of work

| Issue | What | Who |
|---|---|---|
| #294 | The dialogues: brief, drafting script, checks, then the review | Agent builds. The owner runs the drafting and reviews |
| #295 | The new scripts, the hostile turns, the blind comparison and the timing run | Agent builds. The owner runs and judges |
| #296 | The setting that switches personas, and its pin | Agent |
| #297 | The training, the five bars and the decision | The owner starts the training, deploys and decides |

The first three can run side by side. #297 needs all of them, and **no training starts until the design document has
its exception** (below). The owner's review sets the date.

## What changes in other documents

- **ARCHITECTURE §6, Models:** "no fine-tuning" gets this one exception. "No self-hosting" stays.
- **ROADMAP:** the same exception beside "model training or self-hosting".
- **`agent-platform-governance.md`:** the approved exception, beside the model pins.
- **`provider-zero-retention.md`:** a new Pending row for drafting, tuning and the tuned persona.
- **POLICY:** no change. Its rule bans training on sessions, which stays banned.
- **SDD §2.3 (owner):** the design document lists model training as a non-goal. It needs the same exception, and only
  the owner can change it.
- **Real students:** no change. Using the tuned persona with them needs its own decision at the release gate (#70).

## Not known yet

- Whether tuned models keep the zero-retention settings and the response filters.
- Which of Google's two price notes applies.
- Whether tuning learns from every client reply in a dialogue or only the last one. Google's page on preparing the data
  doesn't say. #294 finds out before the training file is built, because it decides how dialogues are split into
  examples, and that changes the training cost.
- How many passes work best. The set-aside dialogues will show when more training stops helping.

## Sources

Read on 2027-01-01:

- [Supervised tuning for Gemini](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/tuning/supervised-tuning) and
  [preparing the data](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/tuning/supervised-tuning/prepare-data)
- [Release notes](https://docs.cloud.google.com/gemini-enterprise-agent-platform/release-notes): tuning `gemini-3.8-flash` is GA
  (2026-11-20), on the `us` and `eu` endpoints
- [Pricing](https://cloud.google.com/gemini-enterprise-agent-platform/generative-ai/pricing)
- [Google Cloud service terms](https://cloud.google.com/terms/service-terms) (section 17, quoted above)
- [Can I use my Outputs to train an AI model?](https://support.claude.com/en/articles/12326764-can-i-use-my-outputs-to-train-an-ai-model)
  (Anthropic, 2026-03-16)

Repo: `specs/067-persona-harness/verification.md` (live run), `agent-platform-governance.md`. The Gemma proposal is in
the comment of 2027-01-01 on #218.
