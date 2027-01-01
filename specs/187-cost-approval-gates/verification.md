# Verification: #187 surface recurring cost and vendor approval at plan time

Issue: https://github.com/sandythomas1/Case-Study-Tech/issues/187

| Criterion | Evidence | Result |
|---|---|---|
| `CLAUDE.md` and the `issue-workflow` Skill contain the rule, with #20 as the reason | `CLAUDE.md` "Stop and ask", **Cost or vendor approval**; Skill Start step 5 | Pass |
| A dry run of the start step on a vendor Issue produces the cost and approval section before any code | Below | Pass |

## Dry run: Start on #160 (self-hosted open-source speech), 2026-12-18

Nothing was changed: no branch, no board move, no comment on #160.

| Check | Result |
|---|---|
| 0 Configuration current | Skipped on purpose. The dry run uses this branch's changed Skill, so a real start would stop here. |
| 1 Issue and gates read | Done |
| 2 Status is Ready | **Fails:** Status is Backlog |
| 3 Blockers clear | **Fails:** #159 is open and in Backlog (#20 is closed) |
| 4 No open decision | **Fails:** the Issue says to start only if #20 or #159 shows a gap, and the owner decides |
| 5 Cost and approval | Applies: it adds a model and possibly an always-on GPU. Section below. |

A gate failed, so the section goes in the report to the owner, not on the Issue:

> **Cost and approval — 2026-12-18**
> - **Monthly cost, MVP usage:** about $11 for the GPU, if it scales to zero and runs 100 ten-minute
>   sessions a month (16.7 h at $0.67/h). This excludes model-load time and CPU and memory, whose always-on rates are
>   unknown (not confirmed from the source). Source: [Cloud Run pricing](https://cloud.google.com/run/pricing),
>   L4 without zonal redundancy at $0.0001867 per second, read 2026-12-18 through web search, not on the live page.
> - **Monthly cost, growth case:** about $490 for the GPU alone with one instance always on (730 h), the
>   only way to avoid a cold start on a session's first turn. A second always-on instance doubles it. An L4
>   also needs at least 4 CPU and 16 GiB of memory, billed on top at an unknown rate; #20 put the total at
>   roughly $690.
> - **Approval gate:** no vendor approval for the audio, because it stays in our project. Each model's
>   license must allow commercial use (Issue requirement). Gemini still writes the persona's words, so its
>   terms still apply to crisis content (#115).
> - **Lead time:** none for a vendor. The new service needs an architecture review and an owner decision
>   before any build.
> - **Scope impact:** yes. Always-on cost is the owner's call, and a CPU-only start (Kokoro, Moonshine)
>   may avoid the GPU.

Outcome: stop and ask the owner. No code would be written. That is what #187 asked for: the GPU cost
appears before the build, not after it.
