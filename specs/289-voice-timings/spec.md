# #289 Time spoken turns, old order and new

**Outcome:** the owner can decide the voice speed target (PA-2) from real numbers. This part is the code. The run and the
decision are the owner's.

## Requirements

- R1. The `voice_turn` log line carries the conduct check's own time and the persona's own time.
- R2. The line still carries numbers and fixed names only (DAT-7). The times never reach the app.
- R3. A turn whose reply wasn't spoken has no speech time, so it can't pass as a fast one.
- R4. A script reads saved log lines and prints p50 and p95 for each stage and for the whole turn: measured, and as it
  would have been with one call after the other.
- R5. The script counts the turns it couldn't time, by reason. It never prints anything from the file but numbers.
- R6. The steps for the run are written down, and the log command has been tried.

## Not in this part

Running the 30 turns, and deciding the target.
