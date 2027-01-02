# 288: Speak a reply's sentences in parallel

**Outcome:** the time to turn a reply into speech drops from the whole reply to about its longest sentence, and it sounds
as good. Design: `docs/decisions/voice-latency.md`, step 1. The Issue holds the acceptance criteria.

## Requirements

- R1. The reply is split at sentence ends into parts that are spoken at the same time, at most 4 at once in a turn.
- R2. The parts hold the same words in the same order, and never more characters than the reply.
- R3. A part is long enough to sound natural. There is no break after a title ("Dr. Lee"), at "…" or "...", before a
  small letter, or around a very short sentence.
- R4. The audio is joined in the reply's order, whichever part is ready first.
- R5. If any part fails, is empty or is late, the other calls stop and the reply comes back as text, as today (#43 R5).
- R6. No call is still running when the turn answers.
- R7. The owner has heard joined replies next to single-call ones before this is deployed.

## Not in this change

Sending the first sentence early (#291), and timing it live (#289).
