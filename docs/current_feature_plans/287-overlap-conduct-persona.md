# Overlap the conduct check and the persona on spoken turns
Branch: feature/287-overlap-conduct-persona · Lead run: 2027-01-01 · Status: verifying
Intent: spoken turns take as long as the slower call; the check still decides; text turns unchanged
Change surfaces: session service turn, conduct safeguard order (owner-approved, #178)
Likely touch points: services/session/cst_session/lifecycle.py, its tests, docstrings, specs/33 notes, ARCHITECTURE flow 3
Coordination: #288 touches voice.py only
