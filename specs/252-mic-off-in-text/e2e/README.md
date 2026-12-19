# #252 web e2e and demo

Two specs on top of #68's harness. Set it up as `specs/216-turn-numbers/e2e/README.md` says, copying this folder's specs instead, then run
`npx playwright test`, or the demo config with `PR_DEMO=1`. It fails on a build from before the fix: the track stays `live`.
