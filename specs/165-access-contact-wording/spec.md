# 165 — Access-screen contact wording

Issue: #165 · Review Depth: Standard · Branch: `feature/165-access-contact-wording`

## Outcome
A student who is denied access, or whose account can't request access, is told to contact their
program administrator. The screens no longer name an instructor, a role the product doesn't have
(POLICY §1, ACC-6).

## Requirements
- R1: The denied screen reads "This account doesn't have access to practice sessions. If you think
  this is a mistake, contact your program administrator." (OD-1, owner 2026-12-03).
- R2: The can't-request notice reads "This account can't be used to request access. Sign out and try a
  different Google account, or contact your program administrator." (OD-1).
- R3: No other student-facing string names an instructor as a contact or approver. The ETH-1 boundary
  ("…replace a licensed instructor or supervisor.") stays as it is.

## Acceptance criteria
- AC1: no student-facing string names an instructor as a contact or approver, except the ETH-1 boundary (test).
- AC2: the denied and can't-request screens show the approved wording (test plus screenshots at 1280 and 390).

## Non-goals
- Any other access-screen copy, layout or behavior.
- Adding a contact email or name.
