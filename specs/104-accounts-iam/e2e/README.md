# #104 web e2e and demo

One spec on top of #68's harness. Set it up as `specs/216-turn-numbers/e2e/README.md` says, copying this folder's spec instead, then run
`npx playwright test`, or the demo config with `PR_DEMO=1`. It also needs `uv`, because the check it calls is the accounts service's own.
