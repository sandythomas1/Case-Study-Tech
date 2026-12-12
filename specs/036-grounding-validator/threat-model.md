# Threat model

The grader receives a verified completed session and an untrusted grading proposal. A generated example can attach a real excerpt to an invented inline quote, omit evidence, name a nonexistent turn in prose, misname an instrument score, or state a numerical result in a narrative that must carry none. Exact turn/speaker/excerpt comparisons run in memory against the original transcript text. A cited excerpt must hold a whole word of two or more letters and start and end on word edges, so a fragment such as "kill" cannot be cut out of "skill".

Quotations and turn references belong only in the structured evidence. Feedback prose may carry neither. `cst_grading/prose.py` inspects a folded copy of the prose and leaves the emitted text unchanged. The folding removes format characters (zero-width and soft hyphens), removes accents and combining marks after a full decomposition, applies compatibility forms (fullwidth letters and digits) and casefolding, and maps Cyrillic and Greek lookalikes to Latin.
- **Turn references.** The check matches any digit (`\d`, every script), number or ordinal words, the nouns turn, message, response, reply, utterance, statement and exchange, and the `#7` and `T7` shorthands.
- **Quotations.** Every Unicode initial or final quotation mark is rejected, as are the prime, dingbat, Hebrew, CJK and fullwidth lookalikes and any apostrophe that is not part of a contraction or a plural possessive.
- **Instrument names.** The check compares compact forms with every separator removed, built from word edges in the unsquashed text, and covers `l` or `1` written for `I` and names glued to a score word.
- **Numerical results.** The check pairs a score word with a number, catches fractions of five and level numbers, and catches the rubric's own level labels used as a result.

A rejected quotation or turn reference returns `evidence_check`. An instrument name or numerical result returns `grading`. Both return fixed failure metadata and the `new_practice` action, and never reach the score receipt.

Deterministic prose checks are a deny-list. They trade a small false-rejection risk for closing known spellings. False rejection is the student-facing cost, because the student is told grading failed, so ordinary counseling wording is pinned by control tests. A paraphrase that names a turn in other words ("when the client mentioned sleep") is not a numbered reference and still passes. Whether that paraphrase is relevant is a contextual question.

A correct citation can still be irrelevant to a contextual judgment. Traceability does not confer contextual approval. Numerical output still requires both an affirmative contextual attestation and exact-configuration calibration. Without a contextual verdict, the owner accepted traceable narrative feedback (2026-12-11, `plan.md`). The provider boundary, persistence and content-free logging rules remain governed by the existing grader design.
