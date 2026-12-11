# Capture index

These captures were rendered on 2026-11-30 from the pinned Make source (see [../README.md](../README.md)).
They are references only. Build from them and the SDD figures, not from the prototype markup (PA-8).

## How they were made

- The pinned source ran locally with Vite 8 and React 19. Playwright 1.65 with Chromium took the shots.
- Viewports: web 1280×800, iOS 390×844, Android 412×915. Device scale factor 1.
- The page was set to the device size. The prototype's own tools are hidden in every shot: the
  platform toggle, the reviewer panel and its button. The flow page (scene 30) is itself a reviewer
  tool and is not a product screen.
- Animations were frozen, so the voice pulse and the grading bars show one still frame.
- "Full" means the whole scrolling screen, taller than the viewport. "Viewport" means one screen
  height. Dialogs and the grading screen are viewport shots.
- Web fonts loaded in every shot: DM Sans 400, 600 and 700, and Manrope 600 and 800. Android also
  uses Roboto for its top bar and tabs.
- Every image is synthetic. There is no real person, account or score in any of them.
- Totals: 90 files, 6,209,479 bytes. Failed captures: 0.

## By screen and state

| # | Screen or state | Prototype id | Web | iOS | Android |
|---|---|---|---|---|---|
| 01 | Welcome and Google sign-in | `Screen welcome` | [Web](web-01-welcome.png) | [iOS](ios-01-welcome.png) | [Android](android-01-welcome.png) |
| 02 | Welcome with sign-in failure | `ReviewState signin-failed` | [Web](web-02-welcome-signin-failed.png) | [iOS](ios-02-welcome-signin-failed.png) | [Android](android-02-welcome-signin-failed.png) |
| 03 | Scenario library | `Screen library` | [Web](web-03-library.png) | [iOS](ios-03-library.png) | [Android](android-03-library.png) |
| 04 | Preparation, routine scenario | `Screen prep (routine)` | [Web](web-04-prep-routine.png) | [iOS](ios-04-prep-routine.png) | [Android](android-04-prep-routine.png) |
| 05 | Preparation, crisis scenario before opt-in; start buttons disabled | `Screen prep (crisis, opt-in unchecked)` | [Web](web-05-prep-crisis-locked.png) | [iOS](ios-05-prep-crisis-locked.png) | [Android](android-05-prep-crisis-locked.png) |
| 06 | Preparation, crisis scenario after explicit opt-in | `Screen prep (crisis, opted in)` | [Web](web-06-prep-crisis-opted-in.png) | [iOS](ios-06-prep-crisis-opted-in.png) | [Android](android-06-prep-crisis-opted-in.png) |
| 07 | Preparation while offline; start buttons disabled | `ReviewState offline` | [Web](web-07-prep-offline.png) | [iOS](ios-07-prep-offline.png) | [Android](android-07-prep-offline.png) |
| 08 | Voice check | `Screen voice-check` | [Web](web-08-voice-check.png) | [iOS](ios-08-voice-check.png) | [Android](android-08-voice-check.png) |
| 09 | Microphone denied | `ReviewState mic-denied` | [Web](web-09-voice-check-mic-denied.png) | [iOS](ios-09-voice-check-mic-denied.png) | [Android](android-09-voice-check-mic-denied.png) |
| 10 | Voice session, client speaking | `Screen voice (speaking)` | [Web](web-10-voice-session-speaking.png) | [iOS](ios-10-voice-session-speaking.png) | [Android](android-10-voice-session-speaking.png) |
| 11 | Voice session, listening to student (after 3.5 s toggle) | `Screen voice (listening)` | [Web](web-11-voice-session-listening.png) | [iOS](ios-11-voice-session-listening.png) | [Android](android-11-voice-session-listening.png) |
| 12 | Voice dropped; conversation intact | `ReviewState voice-interrupted` | [Web](web-12-voice-interrupted.png) | [iOS](ios-12-voice-interrupted.png) | [Android](android-12-voice-interrupted.png) |
| 13 | Conversation lost; unscored | `ReviewState conversation-lost` | [Web](web-13-voice-conversation-lost.png) | [iOS](ios-13-voice-conversation-lost.png) | [Android](android-13-voice-conversation-lost.png) |
| 14 | New text session after a lost conversation | `Screen text (fresh)` | [Web](web-14-text-session-new-after-lost.png) | [iOS](ios-14-text-session-new-after-lost.png) | [Android](android-14-text-session-new-after-lost.png) |
| 15 | Conduct warning banner in session | `ReviewState conduct-warning` | [Web](web-15-voice-conduct-warning.png) | [iOS](ios-15-voice-conduct-warning.png) | [Android](android-15-voice-conduct-warning.png) |
| 16 | Session ended for conduct; unscored | `ReviewState conduct-ended` | [Web](web-16-voice-conduct-ended.png) | [iOS](ios-16-voice-conduct-ended.png) | [Android](android-16-voice-conduct-ended.png) |
| 17 | Text session | `Screen text` | [Web](web-17-text-session.png) | [iOS](ios-17-text-session.png) | [Android](android-17-text-session.png) |
| 18 | Grading in progress (auto-advances after 2.1 s) | `Screen grading` | [Web](web-18-grading.png) | [iOS](ios-18-grading.png) | [Android](android-18-grading.png) |
| 19 | Grading failed; no score saved | `ReviewState grading-failed` | [Web](web-19-grading-failed.png) | [iOS](ios-19-grading-failed.png) | [Android](android-19-grading-failed.png) |
| 20 | Standard report | `Screen feedback (routine)` | [Web](web-20-report-standard.png) | [iOS](ios-20-report-standard.png) | [Android](android-20-report-standard.png) |
| 21 | Standard report with motivational interviewing note | `Screen feedback (resistant)` | [Web](web-21-report-resistant.png) | [iOS](ios-21-report-resistant.png) | [Android](android-21-report-resistant.png) |
| 22 | Crisis report with safety outcome and resources | `Screen feedback (crisis)` | [Web](web-22-report-crisis.png) | [iOS](ios-22-report-crisis.png) | [Android](android-22-report-crisis.png) |
| 23 | Export (web download card, native share sheet) | `Screen export` | [Web](web-23-export.png) | [iOS](ios-23-export.png) | [Android](android-23-export.png) |
| 24 | Leave report confirmation | `Dialog LeaveDialog` | [Web](web-24-leave-dialog.png) | [iOS](ios-24-leave-dialog.png) | [Android](android-24-leave-dialog.png) |
| 25 | Score history with two sessions (shows the empty-state defect) | `Screen history` | [Web](web-25-history-populated.png) | [iOS](ios-25-history-populated.png) | [Android](android-25-history-populated.png) |
| 26 | Score history with no sessions | `ReviewState empty-history` | [Web](web-26-history-empty.png) | [iOS](ios-26-history-empty.png) | [Android](android-26-history-empty.png) |
| 27 | Account | `Screen account` | [Web](web-27-account.png) | [iOS](ios-27-account.png) | [Android](android-27-account.png) |
| 28 | Delete account confirmation | `Dialog DeleteDialog` | [Web](web-28-delete-dialog.png) | [iOS](ios-28-delete-dialog.png) | [Android](android-28-delete-dialog.png) |
| 29 | Deletion requested | `Screen deletion` | [Web](web-29-deletion.png) | [iOS](ios-29-deletion.png) | [Android](android-29-deletion.png) |
| 30 | Experience flow (prototype reviewer tool) | `Screen flow` | [Web](web-30-flow.png) | [iOS](ios-30-flow.png) | [Android](android-30-flow.png) |

## Every file

| File | Platform | Viewport | Length | Bytes |
|---|---|---|---|---|
| [web-01-welcome.png](web-01-welcome.png) | Web | 1280x800 | Viewport | 94,012 |
| [web-02-welcome-signin-failed.png](web-02-welcome-signin-failed.png) | Web | 1280x800 | Full | 96,914 |
| [web-03-library.png](web-03-library.png) | Web | 1280x800 | Full | 90,240 |
| [web-04-prep-routine.png](web-04-prep-routine.png) | Web | 1280x800 | Full | 96,636 |
| [web-05-prep-crisis-locked.png](web-05-prep-crisis-locked.png) | Web | 1280x800 | Full | 109,374 |
| [web-06-prep-crisis-opted-in.png](web-06-prep-crisis-opted-in.png) | Web | 1280x800 | Full | 109,813 |
| [web-07-prep-offline.png](web-07-prep-offline.png) | Web | 1280x800 | Full | 105,688 |
| [web-08-voice-check.png](web-08-voice-check.png) | Web | 1280x800 | Viewport | 35,161 |
| [web-09-voice-check-mic-denied.png](web-09-voice-check-mic-denied.png) | Web | 1280x800 | Viewport | 29,696 |
| [web-10-voice-session-speaking.png](web-10-voice-session-speaking.png) | Web | 1280x800 | Viewport | 77,148 |
| [web-11-voice-session-listening.png](web-11-voice-session-listening.png) | Web | 1280x800 | Viewport | 77,783 |
| [web-12-voice-interrupted.png](web-12-voice-interrupted.png) | Web | 1280x800 | Viewport | 57,046 |
| [web-13-voice-conversation-lost.png](web-13-voice-conversation-lost.png) | Web | 1280x800 | Viewport | 54,429 |
| [web-14-text-session-new-after-lost.png](web-14-text-session-new-after-lost.png) | Web | 1280x800 | Viewport | 42,573 |
| [web-15-voice-conduct-warning.png](web-15-voice-conduct-warning.png) | Web | 1280x800 | Viewport | 84,945 |
| [web-16-voice-conduct-ended.png](web-16-voice-conduct-ended.png) | Web | 1280x800 | Viewport | 51,254 |
| [web-17-text-session.png](web-17-text-session.png) | Web | 1280x800 | Full | 61,314 |
| [web-18-grading.png](web-18-grading.png) | Web | 1280x800 | Viewport | 25,418 |
| [web-19-grading-failed.png](web-19-grading-failed.png) | Web | 1280x800 | Viewport | 33,025 |
| [web-20-report-standard.png](web-20-report-standard.png) | Web | 1280x800 | Full | 168,678 |
| [web-21-report-resistant.png](web-21-report-resistant.png) | Web | 1280x800 | Full | 174,052 |
| [web-22-report-crisis.png](web-22-report-crisis.png) | Web | 1280x800 | Full | 205,935 |
| [web-23-export.png](web-23-export.png) | Web | 1280x800 | Viewport | 31,499 |
| [web-24-leave-dialog.png](web-24-leave-dialog.png) | Web | 1280x800 | Viewport | 164,471 |
| [web-25-history-populated.png](web-25-history-populated.png) | Web | 1280x800 | Full | 96,743 |
| [web-26-history-empty.png](web-26-history-empty.png) | Web | 1280x800 | Viewport | 57,824 |
| [web-27-account.png](web-27-account.png) | Web | 1280x800 | Viewport | 57,654 |
| [web-28-delete-dialog.png](web-28-delete-dialog.png) | Web | 1280x800 | Viewport | 88,603 |
| [web-29-deletion.png](web-29-deletion.png) | Web | 1280x800 | Viewport | 27,736 |
| [web-30-flow.png](web-30-flow.png) | Web | 1280x800 | Full | 103,533 |
| [ios-01-welcome.png](ios-01-welcome.png) | iOS | 390x844 | Viewport | 51,305 |
| [ios-02-welcome-signin-failed.png](ios-02-welcome-signin-failed.png) | iOS | 390x844 | Viewport | 53,866 |
| [ios-03-library.png](ios-03-library.png) | iOS | 390x844 | Full | 80,317 |
| [ios-04-prep-routine.png](ios-04-prep-routine.png) | iOS | 390x844 | Full | 76,397 |
| [ios-05-prep-crisis-locked.png](ios-05-prep-crisis-locked.png) | iOS | 390x844 | Full | 87,189 |
| [ios-06-prep-crisis-opted-in.png](ios-06-prep-crisis-opted-in.png) | iOS | 390x844 | Full | 87,440 |
| [ios-07-prep-offline.png](ios-07-prep-offline.png) | iOS | 390x844 | Full | 84,105 |
| [ios-08-voice-check.png](ios-08-voice-check.png) | iOS | 390x844 | Viewport | 31,039 |
| [ios-09-voice-check-mic-denied.png](ios-09-voice-check-mic-denied.png) | iOS | 390x844 | Viewport | 24,687 |
| [ios-10-voice-session-speaking.png](ios-10-voice-session-speaking.png) | iOS | 390x844 | Viewport | 43,319 |
| [ios-11-voice-session-listening.png](ios-11-voice-session-listening.png) | iOS | 390x844 | Viewport | 43,742 |
| [ios-12-voice-interrupted.png](ios-12-voice-interrupted.png) | iOS | 390x844 | Viewport | 28,002 |
| [ios-13-voice-conversation-lost.png](ios-13-voice-conversation-lost.png) | iOS | 390x844 | Viewport | 25,855 |
| [ios-14-text-session-new-after-lost.png](ios-14-text-session-new-after-lost.png) | iOS | 390x844 | Viewport | 32,246 |
| [ios-15-voice-conduct-warning.png](ios-15-voice-conduct-warning.png) | iOS | 390x844 | Viewport | 50,203 |
| [ios-16-voice-conduct-ended.png](ios-16-voice-conduct-ended.png) | iOS | 390x844 | Viewport | 22,469 |
| [ios-17-text-session.png](ios-17-text-session.png) | iOS | 390x844 | Viewport | 47,167 |
| [ios-18-grading.png](ios-18-grading.png) | iOS | 390x844 | Viewport | 21,623 |
| [ios-19-grading-failed.png](ios-19-grading-failed.png) | iOS | 390x844 | Viewport | 25,889 |
| [ios-20-report-standard.png](ios-20-report-standard.png) | iOS | 390x844 | Full | 140,317 |
| [ios-21-report-resistant.png](ios-21-report-resistant.png) | iOS | 390x844 | Full | 145,586 |
| [ios-22-report-crisis.png](ios-22-report-crisis.png) | iOS | 390x844 | Full | 175,696 |
| [ios-23-export.png](ios-23-export.png) | iOS | 390x844 | Full | 19,716 |
| [ios-24-leave-dialog.png](ios-24-leave-dialog.png) | iOS | 390x844 | Viewport | 62,578 |
| [ios-25-history-populated.png](ios-25-history-populated.png) | iOS | 390x844 | Full | 79,112 |
| [ios-26-history-empty.png](ios-26-history-empty.png) | iOS | 390x844 | Viewport | 46,276 |
| [ios-27-account.png](ios-27-account.png) | iOS | 390x844 | Full | 48,605 |
| [ios-28-delete-dialog.png](ios-28-delete-dialog.png) | iOS | 390x844 | Viewport | 57,830 |
| [ios-29-deletion.png](ios-29-deletion.png) | iOS | 390x844 | Viewport | 23,804 |
| [ios-30-flow.png](ios-30-flow.png) | iOS | 390x844 | Full | 122,698 |
| [android-01-welcome.png](android-01-welcome.png) | Android | 412x915 | Viewport | 51,521 |
| [android-02-welcome-signin-failed.png](android-02-welcome-signin-failed.png) | Android | 412x915 | Viewport | 53,657 |
| [android-03-library.png](android-03-library.png) | Android | 412x915 | Full | 81,738 |
| [android-04-prep-routine.png](android-04-prep-routine.png) | Android | 412x915 | Full | 76,704 |
| [android-05-prep-crisis-locked.png](android-05-prep-crisis-locked.png) | Android | 412x915 | Full | 88,950 |
| [android-06-prep-crisis-opted-in.png](android-06-prep-crisis-opted-in.png) | Android | 412x915 | Full | 89,207 |
| [android-07-prep-offline.png](android-07-prep-offline.png) | Android | 412x915 | Full | 84,456 |
| [android-08-voice-check.png](android-08-voice-check.png) | Android | 412x915 | Viewport | 31,058 |
| [android-09-voice-check-mic-denied.png](android-09-voice-check-mic-denied.png) | Android | 412x915 | Viewport | 24,879 |
| [android-10-voice-session-speaking.png](android-10-voice-session-speaking.png) | Android | 412x915 | Viewport | 43,882 |
| [android-11-voice-session-listening.png](android-11-voice-session-listening.png) | Android | 412x915 | Viewport | 44,247 |
| [android-12-voice-interrupted.png](android-12-voice-interrupted.png) | Android | 412x915 | Viewport | 27,875 |
| [android-13-voice-conversation-lost.png](android-13-voice-conversation-lost.png) | Android | 412x915 | Viewport | 26,430 |
| [android-14-text-session-new-after-lost.png](android-14-text-session-new-after-lost.png) | Android | 412x915 | Viewport | 32,480 |
| [android-15-voice-conduct-warning.png](android-15-voice-conduct-warning.png) | Android | 412x915 | Viewport | 50,774 |
| [android-16-voice-conduct-ended.png](android-16-voice-conduct-ended.png) | Android | 412x915 | Viewport | 22,986 |
| [android-17-text-session.png](android-17-text-session.png) | Android | 412x915 | Viewport | 47,575 |
| [android-18-grading.png](android-18-grading.png) | Android | 412x915 | Viewport | 21,312 |
| [android-19-grading-failed.png](android-19-grading-failed.png) | Android | 412x915 | Viewport | 28,139 |
| [android-20-report-standard.png](android-20-report-standard.png) | Android | 412x915 | Full | 139,150 |
| [android-21-report-resistant.png](android-21-report-resistant.png) | Android | 412x915 | Full | 144,444 |
| [android-22-report-crisis.png](android-22-report-crisis.png) | Android | 412x915 | Full | 174,753 |
| [android-23-export.png](android-23-export.png) | Android | 412x915 | Full | 20,551 |
| [android-24-leave-dialog.png](android-24-leave-dialog.png) | Android | 412x915 | Viewport | 69,921 |
| [android-25-history-populated.png](android-25-history-populated.png) | Android | 412x915 | Full | 78,866 |
| [android-26-history-empty.png](android-26-history-empty.png) | Android | 412x915 | Viewport | 46,476 |
| [android-27-account.png](android-27-account.png) | Android | 412x915 | Viewport | 48,645 |
| [android-28-delete-dialog.png](android-28-delete-dialog.png) | Android | 412x915 | Viewport | 62,520 |
| [android-29-deletion.png](android-29-deletion.png) | Android | 412x915 | Viewport | 25,389 |
| [android-30-flow.png](android-30-flow.png) | Android | 412x915 | Full | 122,619 |
