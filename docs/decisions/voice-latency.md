# Faster voice replies: overlap first, then stream

**Status:** Accepted, 2027-01-01, #178. The overlap is built (#287) and not deployed yet. The rest isn't built; the
build Issues are at the end. It changes when the persona is called on a spoken turn and adds a second gateway
(ARCHITECTURE AD-4, `speech-provider.md` D-2).

**Owner decision, 2027-01-01:** "Overlap and stream", which is option B below. The choice came with this
description: "An estimated 2.5 seconds faster, and speech starts sooner. Needs a second gateway you create by
hand, built on a Google preview feature." The owner saw the recommended option, A, beside it.

**Rules this record applies:** PA-2 (p50 ≤ 2.0 s, p95 ≤ 3.5 s) · SAF-1 to SAF-3 · RC-16 · AD-1, AD-4 ·
DAT-1, DAT-4, DAT-7.

## The short version

- When this was decided, a spoken turn took about 6 to 8 s. The two model calls ran one after the other, and nothing
  played until the whole reply was spoken. The live app still works this way until #287 is deployed.
- **Running the conduct check and the persona call at the same time** saves about 2 s with no new
  service, vendor or gateway. That is step 1.
- **Streaming the reply** saves another 0.5 to 1 s. Google's API Gateway can now stream, in preview, so it
  needs a second gateway, not a new kind of edge. That is step 2.
- **Both PA-2 targets are out of reach on any of these paths** while the conduct check gates the reply. In 42 timed
  turns the check alone took a median of 2.1 s, against a target of 2.0 s for the whole turn, and 3.7 s at p90, against
  a p95 target of 3.5 s. The targets or the check have to change; see "What PA-2 would take".

## Where the time goes

| Stage | Bench, 2026-12-06 (30 turns, p50) | Live, 2026-12-13 (typical of 3 turns) | Notes |
|---|---|---|---|
| Network and gateway | 0.36 s | not split out | |
| Speech to text | 0.60 s | 0.7 s | Starts after the whole recording is uploaded |
| Conduct check | not in the bench | inside the 3.7 s | 42-turn probe (#33): median 2.1 s, p90 3.7 s, and 2.4% of turns passed the 8 s limit and failed. An earlier 14-turn probe: median 1.88 s, p90 2.90 s |
| Persona reply | 3.22 s | 3.7 s with the check | Default thinking, on both dates |
| Text to speech | 1.26 s | 1.7 s | One call for the whole reply |
| **Request total** | **5.75 s** (p95 7.42 s) | **6.3, 8.2 and 6.7 s** | |

- **A larger live sample, read from the logs on 2027-01-02:** 26 spoken turns on 14 and 15 December (UTC), in the old
  order and with default thinking. They include the 3 turns above. All 26 were spoken, and the logs show no
  failed turn. Nearest-rank percentiles, inside the service, without network time:

  | Seconds | p50 | p95 | Slowest |
  |---|---|---|---|
  | Speech to text | 0.69 | 1.14 | 1.20 |
  | Conduct check, then persona | 4.68 | 7.00 | 8.62 |
  | Text to speech | 1.18 | 1.82 | 2.16 |
  | **Whole turn** | **6.57** | **8.89** | **11.23** |

- The app also waits for about 1 s of quiet before it decides the student has finished. PA-2 doesn't count
  that, but the student feels it.
- Since then #265 set the persona to LOW thinking. That should shorten its reply, but **it hasn't been
  measured live**. The estimates below assume about 2 s, because the conduct check runs on the same model at
  the same level.

## Step 1: overlap (no new edge)

1. Start the persona call when the transcript is ready, at the same time as the conduct check.
2. **Hold the reply until the check clears it.** If the check ends the session or fails, cancel the persona
   call and drop its text. Nothing unchecked is signed, spoken, shown or logged, so SAF-1 to SAF-3 work as
   they do now.
3. Synthesize the reply's sentences at the same time, and join the audio in order.

**What changes in the rules.** The governance record said "the turn never reaches the persona unchecked".
Under step 1 a spoken turn does reach the persona model, and the reply is thrown away if the check objects. Both
calls already go to the same model, project and region, so no new party sees the turn. This record applies the
owner's decision to **spoken turns only**, because #178 is about voice. Text turns keep the check first.

**Cost:** one wasted persona call on a turn that ends the session or whose check fails. No fixed cost.

## Step 2: stream the reply (second gateway)

One POST per turn stays. The response becomes server-sent events: what was heard, then audio sentence by
sentence, then a final event with the signed state.

```text
app ── POST audio + state ──► streaming gateway ──► session service
                                                     ├─ speech to text
                                                     ├─ conduct check ─┐ in parallel
                                                     └─ persona stream ┘ → first sentence → speech → event
app ◄── heard · audio 1 · audio 2 · final(state) ────┘
```

- **Edge.** API Gateway streaming has been in Public Preview since October 2026 and supports server-sent
  events, gRPC and WebSockets. This replaces the D-2 finding that the gateway can't stream. Google's
  limits today:
  - Streaming is fixed when a gateway is created, so it needs a second gateway with a new host name.
  - Terraform can't create one yet, so the owner would run a gcloud command.
  - It doesn't work with custom domains or a load balancer, and pre-GA terms apply ("as is").
  - The default deadline is 15 s. This route needs its own.
- **A cut stream can look complete** (Google's own warning). The app must treat a turn without the final
  event as failed and retry with the old state. AD-1 makes that safe, because the old state is still valid.
- **No audio plays before the check clears**, so a conduct ending never follows half a spoken reply.
- **Speech stays on REST**, one short call per sentence. The Google gRPC SDK (D-1) isn't needed.
- **Cost:** network traffic isn't charged during the preview, and the normal charge per call still applies.
- **Not confirmed:** streaming gateways in `us-central1` (the region list for gateways includes it, with no separate
  list for streaming), and the price after the preview. #290 tries it first.

## Step 3: full duplex (not recommended now)

A WebSocket would upload speech while the student talks, so the transcript is ready sooner. It needs the
gRPC SDK, streaming recognition on the `us` endpoint, reconnect handling and a new client protocol. It saves
about 0.4 s more than step 2.

## Estimates

These are estimates, **not measurements, and the p95 column is low confidence**. #289 replaces them.

| First audio | Expected p50 | Expected p95 |
|---|---|---|
| Today (LOW thinking) | **6.5 s** | 9–10 s |
| Step 1 | **4.3–4.9 s** | 6–7 s |
| Steps 1 and 2 (chosen) | **3.6–4.0 s** | about 6 s |
| Steps 1 to 3 | **3.2–3.6 s** | 5.5–6 s |

**How they were made.** A simulation of 200,000 turns from the stage timings above. It assumes that:

- the check has the spread of the 42-turn probe, and the persona has a median of 2.0 s with a spread between the bench's
  and the check's
- network and speech to text keep their bench medians. Making the speech takes 1.3 s today, 0.8 to 1.3 s in step 1, and
  0.5 to 0.8 s for the first sentence in step 2, which is ready after about 60% of the persona's reply
- the stages don't affect each other, and turns that hit a time limit are left out, because they fail instead of
  answering late

Two calls that run together take as long as the slower one, so step 1 doesn't cut the time to one call's median. The
owner chose from an earlier version of this table, which added up medians: 6.2 s today, 3.8 to 4.8 s for step 1 and 3.4
to 4.0 s for both steps. The saving is about the same.

## What PA-2 would take

The check's median of 2.1 s is already over the 2.0 s target, before any speech or network time. Its p90 of 3.7 s is
over the 3.5 s target too. Meeting them needs one of:

- **a faster check:** a smaller model (a new model decision, with the #48 safeguard cases re-run), or
- **a new target:** set from the measured runs in #289, for example p50 ≤ 4.0 s and p95 ≤ 6.5 s after both steps.

Playing audio before the check clears isn't an option. It would let the client answer abuse that should have
ended the session (SAF-1).

## The options

| | What you get | What it costs |
|---|---|---|
| A. Step 1 now, then measure (recommended) | About 2 s faster, in the session service only | Accepts that a turn reaches the persona model before its check is done |
| **B. Steps 1 and 2 (chosen)** | About 2.5 s faster, and speech starts sooner | A preview feature, a second gateway created by hand, a new client protocol |
| **C. Keep today's path** | No change in risk | Voice stays at about 6.5 s |

**Why A was recommended.** It takes most of the saving for the least risk, and waiting for API Gateway streaming
to reach GA would remove the Terraform and custom-domain limits. Step 1 comes first either way, because step 2 builds
on it.

**What B accepts:**

- a preview feature with no published price after the preview
- a gateway that Terraform doesn't manage
- a harder failure to handle. Today a reply that can't be spoken comes back whole, as text, and the turn counts (#43 R5).
  Once the first sentence has played, speech can still fail on the second. What the student gets then isn't decided
  yet. It is a question for the owner in #291.

**Limits on B,** set by the Lead inside the decision, because they match the current rules for voice (PA-3, #219). The
streaming gateway is for the development project and synthetic data only. Before real
students use it, the feature must be GA, or its preview terms must pass the same check as every other service that
carries session content (#19, #115). Today's route stays, as the fallback.

## Build Issues, in order

| Issue | What | Waits for |
|---|---|---|
| #287 | Run the conduct check and the persona together on a spoken turn | This record |
| #288 | Speak a reply's sentences in parallel | This record |
| #289 | Time 30 live turns, old order and new, then decide the PA-2 target | The code: nothing. The run: #287 and #288, deployed together |
| #290 | A streaming gateway in development | This record; the owner creates it |
| #291 | Stream the reply from the session service | #287, #290 |
| #292 | Play the streamed reply in the app | #278, #291 |

**No "before" run is needed.** The logs already hold 26 turns in the old order (above), with default thinking. And #289 logs the check's own time. A turn in the new order waits for the slower of the
two calls, and in the old order it would have waited for both, so each timed turn shows both numbers. The old order's
time is calculated, not observed. LOW thinking (#265) isn't deployed yet either, so the run also gives its first live
timing.

## How to time a run (#289)

Owner only, after the deploy that has #287, #288 and #289. About $0.20 for speech, plus the model calls.

1. On the development web app, speak 30 made-up turns with a test account. Use the first 30 lines
   in `services/session/cst_session/bench/script.py`: 15 in a routine intake session, then 15 in a resistant client
   session, because a session lasts 10 minutes. If the client's reply doesn't fit the next line, say the line anyway. If a
   turn fails, go on to the next line. Type nothing during the run.
2. Save the log lines. `--freshness` must cover the run and nothing before it. In PowerShell, from the repo root:

   ```powershell
   New-Item -ItemType Directory -Force tmp | Out-Null
   gcloud.cmd logging read 'resource.labels.service_name=session AND (jsonPayload.event:voice_turn OR jsonPayload.event:state_rejected OR jsonPayload.event=(conduct_unavailable OR persona_failed OR unhandled_error))' --project=casestudy-tech-dev-2e03d0 --freshness=1h --limit=500 '--format=json(jsonPayload)' > tmp\voice-timings.json
   ```

3. Work out the numbers:

   ```powershell
   uv run --directory services/session python -m scripts.voice_timings ../../tmp/voice-timings.json
   ```

4. Record the output in this file, as numbers only, with the date, the persona setting (`persona_backend_prompted` or
   `persona_backend_tuned` in the startup logs), and whether #265 and #288 were live. Then delete the saved file.

**How to read it:**

- "One after the other" is calculated: the measured turn plus the faster call's time. It isn't observed.
- **It isn't the December app.** It shows what #287 alone saves. Both totals also have LOW thinking (#265) and sentences
  spoken at the same time (#288), if those are live. The 26 December turns had none of the three.
- The times are the service's own. They leave out the sign-in check and the network, about 0.36 s on the bench. PA-2
  counts both, up to the moment the first audio plays. The bench timed that whole path (5.75 s at p50). The live voice
  screen doesn't.
- Turns with no reply have no time. The script counts them by reason. **Check that the counts add up to the turns you
  spoke.** A turn refused for its audio, its scenario or its text writes no line.
- **`persona_ms` changed meaning in #289.** On the `voice_turn` line it is now the persona's own time. Before, it was the
  check and the persona together. Older lines have no `conduct_ms`, so the script leaves them out.

## Sources

Read on 2027-01-01:

- [Streaming comes to API Gateway](https://developers.googleblog.com/en/streaming-comes-to-api-gateway-real-time-and-ai-ready-apis-without-changing-your-spec/)
  (2026-10-22)
- [Configure streaming on API Gateway](https://docs.cloud.google.com/api-gateway/docs/streaming-configure)
- [Bidirectional streaming speech synthesis](https://docs.cloud.google.com/text-to-speech/docs/create-audio-text-streaming)

Repo: `speech-provider.md` (bench results), `specs/33-conduct-safeguards/verification.md` and
`cst_session/conduct/agent_platform.py` (check timings), #219 (live run).

## Before any streaming adapter (#278)

`voiceInterrupted` in `apps/student/src/session/conversation.ts` only acts in the `sending` phase. If a spoken
turn that was already sent is reported as interrupted after the time ran out, `voiceTurn` stays true, the app
believes a turn is still in flight, and the session never ends. The live adapter can't reach this today: it
reports an interruption only before it sends, and its call never throws. A streaming adapter could, so step 2
must fix the reducer first, with a test.
