# #240 The 988 crisis-line link opens from the keyboard on web

Source: Issue #240. Constrained by POLICY ETH-4 (WCAG 2.2 AA for web).

**Outcome.** A keyboard user can open the 988 link in the feedback report, without losing the report or
the sign-in.

## Requirements
1. On web the 988 link has a real address, so the browser follows Enter. It opens in a new tab, once.
2. Opening it leaves the report on screen and the student signed in.
3. Every other `role="link"` in `apps/student/src` answers Enter on web.
4. Wording, look and iOS/Android behaviour are unchanged.

## Non-goals
Changing the support wording or where it appears (Issue #240).

## Link inventory (requirement 3)
| Link | Address on web | Result |
|---|---|---|
| 988 link, `report/ReportBody.tsx` | none | Fixed here |
| `HeaderTabs`, `components/presentation/Navigation.tsx` | none. Unused on `dev`, but open PR #231 builds the web header from it | Fixed here: `href` is now required |
| Back, `admin/QueueControls.tsx` | yes, since #76 | Works |
| Review access requests, `admin/AdminEntry.tsx` | yes, from Expo Router | Works |
| Back to library, `preparation/BackLink.tsx` | yes, from Expo Router | Works |
| Bottom tabs | yes, from React Navigation | Work |
| `PreviewLink`, `components/PreviewScreen.tsx` | yes, from Expo Router | Has no callers, so there is nothing to press |
