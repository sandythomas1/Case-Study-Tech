# Conduct safeguards (#33)
Branch: feature/33-conduct-safeguards · Lead run: 2026-12-10 13:00 (overnight) · Status: in progress (owner decisions 1A, 2A, 3A, 2026-12-10)
Intent: one warning then an unscored end for repeated demeaning language; immediate unscored end for targeted threats, slurs and harassment; no automatic end for quotes, nondirected frustration or uncertain recognition; content-free safeguard logs. Must pass every #48 case.
Change surfaces: session domain (conduct rules), signed state (per-turn warning flag), turn API response, student session screens, logging.
Likely touch points: services/session/cst_session/{conduct/,lifecycle.py,state.py,api.py,main.py}, services/session/tests/, apps/student/src/session/.
Coordination: #48 is merged (its active plan is stale and can be archived). #44 owns lost/interrupted states on the same screen; #38 owns the report failure card (W76 reused, not forked). Classifier choice parked for the owner.
