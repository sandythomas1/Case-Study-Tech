# #247 The report says how many messages it is based on

Source: Issue #247. Owner decision, 2026-12-19: "Based on 12 messages in your conversation".

**Outcome.** The count no longer seems to disagree with the quotes. It counts both speakers' messages, while a quote's turn label
counts one speaker's (#216).

## Requirements
1. W56 says "messages", and "1 message" for one. The screen and the export share it.
2. The contract's `turn_count` and the turn labels don't change.
