# Threat model

The grader receives a verified completed session and an untrusted grading proposal. A generated example can attach a real excerpt to an invented inline quote, omit evidence, or misname an instrument score. Exact turn/speaker/excerpt comparisons run in memory. Quotations and numbered turn references belong in the structured evidence. Feedback prose that uses those forms is rejected. Detection of banned instrument names uses a separate normalized copy of model prose. A rejection returns fixed failure metadata and never reaches the score receipt.

A correct citation can still be irrelevant to a contextual judgment. Traceability does not confer contextual approval, and numerical output still requires both an affirmative contextual attestation and exact-configuration calibration. The provider boundary, persistence, and content-free logging rules remain governed by the existing grader design.
