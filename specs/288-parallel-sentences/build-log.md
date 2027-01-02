# Build log: #288

- **Framing:** one service, one behavior, no new dependency or vendor. The Lead builds it. No architect or UX review: the
  design is settled in `docs/decisions/voice-latency.md`, and nothing on screen changes.
- **Decisions by the Lead:** one rule for where a sentence ends, shared with #265 (`sentences.py`). No part under 40
  characters, because speech made from a few words sounds clipped. At most 4 calls at once in a turn.
- **Found on the way:** a reply that came back without audio was logged with no reason, because the log's allow-list
  dropped the field. It now counts as a failed call and logs `speech_unavailable`.
- **Checks on the tests:** 15 of the 18 first speech tests failed on the old code. Of 14 deliberate mistakes, five got
  through at first. Three tests were too weak and were rewritten. All 14 are caught now.
- **Not verified:** Google's limit on requests per minute for this voice. The page could not be read from this session.
- Dispatch qa-tester: do real turns through the route behave as before, and can any order of finishing mix up, lose or
  leak audio?
- Dispatch policy-reviewer: does splitting a reply change what Google receives, what is logged, or who sees it?
