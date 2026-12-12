# Review

| Finding | Disposition |
| --- | --- |
| Fabricated prose references and quotations could bypass the original citation field checks. | Fixed by requiring structured evidence for numbered references and direct quotes. QA and security retested the reproductions. |
| Generated labels could hide an instrument name with separators or invisible characters. | Fixed using a normalized comparison of untrusted prose. The original excerpt remains authoritative. |
| An absent contextual verdict still permits a structurally traceable narrative, while implementation plan §3.5 requires the cited turn to support the claim. | Accepted gap. Owner decision 2026-12-11, "Allow citation-only (Recommended)": traceable feedback ships as narrative only, and numbers still need an affirmative verdict. Recorded in `plan.md`. |
