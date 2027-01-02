# Faster voice replies: overlap first, then stream

**Status:** Accepted, 2027-01-01, #178. Nothing here is built yet; the build Issues are at the end. It changes
when the persona is called on a spoken turn and adds a second gateway (ARCHITECTURE AD-4, `speech-provider.md`
D-2).

**Owner decision, 2027-01-01:** "Overlap and stream", which is option B below. The choice came with this
description: "An estimated 2.5 seconds faster, and speech starts sooner. Needs a second gateway you create by
hand, built on a Google preview feature." The owner saw the recommended option, A, beside it.

**Rules this record applies:** PA-2 (p50 ≤ 2.0 s, p95 ≤ 3.5 s) · SAF-1 to SAF-3 · RC-16 · AD-1, AD-4 ·
DAT-1, DAT-4, DAT-7.

## The short version

- A spoken turn now takes about 6 to 8 s. The two model calls run one after the other, and nothing plays
  until the whole reply is spoken.
- **Running the conduct check and the persona call at the same time** saves about 2 s with no new
  service, vendor or gateway. That is step 1.
- **Streaming the reply** saves about another second. Google's API Gateway can now stream, in preview, so it
  needs a second gateway, not a new kind of edge. That is step 2.
- **PA-2's 2.0 s is out of reach on any of these paths** while the conduct check gates the reply. That check
  alone has a median of 1.9 s. The target or the check has to change; see "What PA-2 would take".

## Where the time goes

| Stage | Bench, 2026-12-06 (30 turns, p50) | Live, 2026-12-13 (typical of 3 turns) | Notes |
|---|---|---|---|
| Network and gateway | 0.36 s | not split out | |
| Speech to text | 0.60 s | 0.7 s | Starts after the whole recording is uploaded |
| Conduct check | not in the bench | inside the 3.7 s | Own probe (#33): median 1.88 s, p90 2.90 s |
| Persona reply | 3.22 s | 3.7 s with the check | Default thinking, on both dates |
| Text to speech | 1.26 s | 1.7 s | One call for the whole reply |
| **Request total** | **5.75 s** (p95 7.42 s) | **6.3, 8.2 and 6.7 s** | |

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

**What changes in the rules.** The governance record says "the turn never reaches the persona unchecked".
Under step 1 a spoken turn does reach the persona model, and the reply is thrown away if the check objects. Both
calls already go to the same model, project and region, so no new party sees the turn. The owner accepted this
for **spoken turns only**. Text turns keep the check first.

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

These are sums of the stage medians above, not measurements. A sum of medians is only a rough guide to p50,
and none of it predicts p95.

| | Speech to text | Check and persona | Speech | Network | First audio, about |
|---|---|---|---|---|---|
| Today (LOW thinking) | 0.6 s | 1.9 + 2.0 s | 1.3 s | 0.4 s | **6.2 s** |
| Step 1 | 0.6 s | 2.0–2.5 s | 0.8–1.3 s | 0.4 s | **3.8–4.8 s** |
| Steps 1 and 2 | 0.6 s | 1.9–2.2 s | 0.5–0.8 s | 0.4 s | **3.4–4.0 s** |
| Steps 1 to 3 | 0.2 s | 1.9–2.2 s | 0.5–0.8 s | 0.4 s | **3.0–3.6 s** |

## What PA-2 would take

The check's 1.9 s plus any speech and network time is already over 2.0 s. Meeting the target needs one of:

- **a faster check:** a smaller model (a new model decision, with the #48 safeguard cases re-run), or
- **a new target:** for example p50 ≤ 4.0 s and p95 ≤ 6.0 s after step 1, set from a measured run.

Playing audio before the check clears isn't an option. It would let the client answer abuse that should have
ended the session (SAF-1).

## The options

| | What you get | What it costs |
|---|---|---|
| A. Step 1 now, then measure (recommended) | About 2 s faster, in the session service only | Accepts that a turn reaches the persona model before its check is done |
| **B. Steps 1 and 2 (chosen)** | About 2.5 s faster, and speech starts sooner | A preview feature, a second gateway created by hand, a new client protocol |
| **C. Keep today's path** | No change in risk | Voice stays at about 6 s |

**Why A was recommended.** It takes most of the saving for the least risk, and waiting for API Gateway streaming
to reach GA would remove the Terraform and custom-domain limits. **What B accepts:** a preview feature with no
published price after the preview, and a gateway that Terraform doesn't manage. Step 1 comes first either way,
because step 2 builds on it.

**Limits on B.** The streaming gateway is for the development project and synthetic data only. Before real
students use it, the feature must be GA, or its preview terms must pass the same check as every other service that
carries session content (#19, #115). Today's route stays, as the fallback.

## Build Issues, in order

| Issue | What | Waits for |
|---|---|---|
| #287 | Run the conduct check and the persona together on a spoken turn | This record |
| #288 | Speak a reply's sentences in parallel | This record |
| #289 | Time 30 live turns before and after, then decide the PA-2 target | #287, #288, and the owner's deploys |
| #290 | A streaming gateway in development | This record; the owner creates it |
| #291 | Stream the reply from the session service | #287, #290 |
| #292 | Play the streamed reply in the app | #278, #291 |

The first timing run has to happen before #287 is deployed. It also gives the missing LOW-thinking number.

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
