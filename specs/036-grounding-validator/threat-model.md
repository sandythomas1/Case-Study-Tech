# Threat model

The grader receives a verified completed session and an untrusted grading proposal. A generated example can do any of these:
- attach a real excerpt to an invented inline quote;
- omit evidence;
- name a nonexistent turn in prose;
- cut an excerpt so that it changes meaning;
- misname an instrument score;
- state a numerical result in a narrative that must carry none.

Exact turn, speaker and excerpt comparisons run in memory against the original transcript text. A cited excerpt must contain a whole word of two or more letters, and it must start and end on word edges. An apostrophe (`' ’ ʼ ʻ`) or hyphen (`- ‐ ‑`) between letters or digits counts as inside the word. So "kill" cannot be cut from "skill", "suicidal" from "non-suicidal", "t want to hurt myself" from "don't want to hurt myself", or "wasn" from "wasn't".

Quotations and turn references belong only in the structured evidence, so feedback prose may carry neither. `cst_grading/prose.py` checks a normalized copy of the prose and leaves the emitted text unchanged. Normalization does five things:
- removes format characters such as zero-width characters and soft hyphens;
- turns characters that render blank (Hangul fillers, braille blank) into spaces;
- removes accents and combining marks after a full decomposition;
- applies compatibility forms and casefolding;
- maps Latin lookalikes to Latin. These come from Cyrillic, Greek, Armenian and Cherokee letters, small capitals and dotless i.

What each check rejects:
- **Turn references.** An explicit number only. That covers digits in any script after a turn noun (turn, message, response, reply, utterance, statement, exchange, line), including after `(`, `no.`, `n°`, `number`, `numbered`, `#`, `:` or `-`. It also covers a compound number word ("message forty-seven"), the `#7`, `T7` and `(T 47)` shorthands, and digit ordinals ("the 47th turn"). A simple number word counts only after the noun "turn", and only when a determiner or preposition comes first ("in turn seven", "turns three and four"). So "try to turn one closed question into an open one" is prose. Ordinal words ("your first response") are prose too, following the Lead's decision in fix round 2.
- **Quotations.** Any initial or final quotation mark, any character whose Unicode name marks it as a quotation, apostrophe, prime, ditto, turned or reversed comma, geresh or saltillo, and `<<` or `>>`. An apostrophe counts as a quotation unless it forms a contraction or a plural possessive.
- **Instrument names.** The check compares compact forms with every separator removed. They are built from word edges in the unsquashed text, so "MI principles" passes. It reads `l` or `1` as I and allows plural, version and score suffixes (MITIs, MITIv4, MITIscore) and a glued prefix (yourMITI). It also catches the four long instrument names spelled with hyphens or without spaces. ENACT and EQUIP are also English verbs, so in prose they count only as a capitalized acronym, next to a score word, or glued to a version or score.
- **Numerical results.** A score word or a scoring verb paired with a number counts as a result. So does a copula or "earned" with "a 4", decimal points or stars, a fraction of five, a five-point scale, or a level number (including roman numerals II to V). The rubric's own level labels count when used as a result ("at an Emerging level", "at Developing level"). So does a rubric category stem with a colon and a value ("Empathy: 4"). A count ("you asked 4 open questions"), a scaling range ("from 0 to 10"), or a bare "importance rating" is prose.

A rejected quotation or turn reference returns `evidence_check`. An instrument name or numerical result returns `grading`. Both return fixed failure metadata and the `new_practice` action, and neither reaches the score receipt.

The prose checks are deny-lists. A false rejection is the cost a student sees, because the report tells them grading failed, so control tests pin ordinary counseling wording. The realistic way past a deny-list is model drift, or a student prompting the grader through their own transcript. Prose numbers never reach a score record, because records hold only the structured, gated fields. Accepted residuals are listed in `review.md`.

A correct citation can still be irrelevant to a contextual judgment. Traceability does not confer contextual approval. Numerical output still requires an affirmative contextual attestation and exact-configuration calibration. When there is no contextual verdict, the owner accepted traceable narrative feedback (2026-12-11, `plan.md`). The existing grader design still governs the provider boundary, persistence and content-free logging.
