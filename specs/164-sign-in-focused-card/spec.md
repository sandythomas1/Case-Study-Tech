# Spec: Sign-in screen as a focused card, direction B (#164)

> **Status:** clarified · **Date:** 2026-12-03 · Issue: https://github.com/sandythomas1/Case-Study-Tech/issues/164 · Review Depth: Standard review

The Issue body is the source of truth for requirements (R) and acceptance criteria (AC1–AC6). The design
reference is the Claude Design canvas https://claude.ai/artifact/6mZgwKUyCLans8GdfFMxpp, artboards
`BWeb` and `BPhone`. Local copies of the artboard source are in the session scratchpad
`C:\Users\sandy\AppData\Local\Temp\claude\s\770855989788\scratchpad\signin-canvas\project\BWeb.dc.html` and `BPhone.dc.html`.
Owner decisions are quoted in `build-log.md` and on the Issue.

## Outcome
A signed-out student sees one centered card: brand mark, "Sign in to CaseStudy Tech", the intro, a
recognizable "Sign in with Google" button, a short trust line and an approval hint. The ETH-1
boundary sits below it, smaller but complete. Busy and error states appear in one place in the card.

## Non-goals
The access screens (#75 layout stays). No change to auth calls, tokens or routing.