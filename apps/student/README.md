# Student application

One Expo SDK 58 / React Native / strict TypeScript application for web, Android, and iOS. Students sign in with Google only, reach the protected practice screens, sign out, and can request account deletion. Library lists the scenarios, Preparation sets one up, and Session runs a timed text conversation with the simulated client. Report and Score history are still navigation previews: scores are unavailable, and no conversation is saved on the device.

## Install and check

Use Node 24 LTS (24.3.0 or newer in the 24.x line) and npm. Run these commands from `apps/student`:

```sh
npm ci
npm run lint
npm run typecheck
npm test
npx expo install --check
npx expo-doctor
```

`package-lock.json` is the installation contract. Use `npx expo install` for SDK-aware dependency changes and rerun checks. Jest Expo and React Native Testing Library 14 exercise the actual route tree; test files live in `tests/`, outside `src/app`. Route tests replace `src/auth/runtime` with a real session wired to a fake accounts API and an in-memory store (`tests/support/auth.ts`), and replace the native Google module, so they make no network calls.

Write lockfile changes with CI's npm version, not a local npm: `npx -y npm@11.19.1 install --ignore-scripts --no-audit --no-fund`, then confirm `npx -y npm@11.19.1 ci`. Local npm 11.6.2 omits two optional WASM peers (`@emnapi/core`, `@emnapi/runtime`) that `npm ci` in CI requires.

## Configuration

Copy `.env.example` to `.env` and supply the public OAuth client IDs and the HTTPS accounts API address. Never add API keys, provider secrets, or tokens: every `EXPO_PUBLIC_*` value is visible to clients. `.env` files are ignored; only the template is tracked.

`app.json` contains the reviewed public app identity and Router/platform configuration only. `app.config.ts` is a thin layer over it that appends the `expo-secure-store` plugin and, when `GOOGLE_IOS_URL_SCHEME` is set, the Google Sign-In plugin with that public reversed client ID.

Web uses the official Google Identity Services button. Android and iOS use the native Google Sign-In module, which needs a custom development build; Expo Go cannot supply it. Refresh tokens use device SecureStore on native and memory on web; ID tokens live in memory. Closing or reloading a web tab ends that local session.

## Run locally

```sh
npm start
npm run web
npm run android
npm run ios
```

`start` opens the Metro CLI. Use the platform commands individually to open the corresponding client. Web requires a local browser. Android requires Android Studio, its SDK/platform tools, and a running emulator. iOS requires a Mac, Xcode command-line tools, and an installed simulator. Windows can serve and export the iOS bundle but cannot launch its simulator.

For native Google sign-in, build a local debug client instead of Expo Go:

```sh
npx expo run:android
# On macOS with Xcode and a simulator:
npx expo run:ios
```

These commands generate ignored native folders. For iOS, follow [the Mac handoff](../../docs/ios-mac-handoff.md).

## Navigation and access

| Screen | Path | Access |
| --- | --- | --- |
| Welcome | `/` | Public |
| Sign in | `/sign-in` | Public |
| Access | `/access` | Signed in, not yet approved |
| Library | `/library` | Approved |
| Preparation | `/library/preparation` | Approved |
| Session | `/library/session` | Approved |
| Report | `/library/report` | Approved |
| Score history | `/history` | Approved |
| Account | `/account` | Approved |
| Access requests | `/admin/access-requests` | Signed in. Only the admin sees the requests; anyone else sees that the page isn't available |

The root layout uses `Stack.Protected` with three groups that never overlap: signed out (Welcome, Sign in), signed in but not approved (Access), and approved (the `(student)` screens). A visit to a screen outside the current group goes to Sign in, Access or Library, whichever the student's group allows. Sign-in and launch read `/v1/access` before any student screen shows. Until the service answers `approved`, the student sees Access: checking, request access, waiting, not granted, or a check that failed. A failed or unreadable check is never treated as approved. The app re-checks when it comes back to the foreground, and while waiting it re-checks on a backing-off timer for up to 30 minutes. A student screen that is refused because access was taken away sends the student back to Access with a notice. The Access requests screen is its own group: it needs a sign-in but no approval. Session code calls protected endpoints only through `session.protectedRequest`. On launch the app checks a saved sign-in and its access before showing any screen, so a returning approved student's deep link is kept and no protected screen appears early. Access state is never saved on the device. Welcome leads to Sign in. Preparation, Session, and Report stay within the Library stack, with explicit backward links when a screen opens directly. The native URL scheme is `casestudytech` (for example, `casestudytech://library/session`).

The Account screen and the Access screen share the same account actions. Each signs out (clearing the saved sign-in) and requests deletion behind an explicit confirmation. After the service accepts the request, the student is signed out and Sign in confirms the request. If the request fails, the message stays inside the confirmation.

## Access requests (admin)

`/admin/access-requests` (`src/admin/AccessRequestsScreen.tsx`) is where the admin filters, approves, denies, revokes and re-approves access requests (#76, accounts contract #73). The server alone decides who the admin is: the app asks with the smallest pending list (`state=pending&limit=1`), discards the body, and keeps the answer in memory for that sign-in (`src/admin/adminStatus.ts`). Only a 200 shows the "Admin" section with "Review access requests" on Account and Access. Every signed-in account makes that one check when either screen opens. It never changes the student's own access. Until a 200 arrives, the page itself shows only the access screen's checking or error words.

Admin calls go only through `session.adminRequest`, which accepts only the two admin addresses in `src/auth/adminRoutes.ts` and never retries. Each decision is sent once with the request's version. After a conflict, a network error, a timeout or a 5xx the list reloads, and nothing is resent. A 403 `not_authorized` closes the queue and clears its rows. Names and emails are shown as text only: never logged, stored on the device or put in an address. The words are in `src/admin/copy.ts`, except the first-load ones, which come from `src/access/copy.ts`.

## Text session

`/library/session` (`src/session/SessionScreen.tsx`) runs one text conversation (#32). Preparation hands it the scenario, the format, the crisis opt-in, the client's name and avatar tone in app memory (`src/session/startRequest.ts`), never in the URL. The screen takes that request once on mount and clears it, so a reload or a direct visit shows "No practice session is open."; a voice start shows that voice isn't available yet in a build without the voice adapter. The conversation lives only in the screen's state (`src/session/conversation.ts`): nothing it says is logged, stored, put in the URL or sent to analytics, and `tests/session-screen.test.tsx` guards those rules in the source. Text never uses the microphone: it is on only during the voice check and while a voice conversation can go on (`tests/voice-session.test.tsx`, #252). Every word on the screen is in `src/session/copy.ts`.

While a conversation is held the tab bar is hidden, End asks for confirmation, and an in-app back, a swipe or the Android back button asks before leaving. On web a browser back or reload can't be stopped reliably, and the conversation is cleared like any other leave. While the session is being graded, the waiting screen covers the conversation, going back asks a question of its own (#251), and a reload or closing the tab asks first (#228). The timer counts down from the server's remaining time and ends the session itself at zero; a reply that arrives after time is up is never shown. A lost attempt offers a fresh text session, which shows a neutral notice that the incomplete attempt was not scored. Until feedback reports arrive (#38) the ended card says the session wasn't scored. The ended card's second paragraph depends on the end reason the service gives (`grading_unavailable`, `empty_session`, `not_gradable`, or a general one for a reason this version doesn't know).

While a conversation is held and the app is inactive or in the background (`AppState`), an opaque "Conversation hidden" cover sits over the thread and the message box, so the app-switcher picture shows no conversation (DAT-1). It is kept from screen readers and goes away when the app is active. Android can take that picture before JavaScript draws the cover; blocking it for certain (FLAG_SECURE) is an open owner decision. On web, `pagehide` clears the conversation synchronously (`src/session/usePageHide.web.ts`), so a page restored by Back from the browser's page cache never shows the thread, the draft or the session state; the student sees the lost card and can start again.

## Export

```sh
npm run export:web
npm run export:android
npm run export:ios
```

Outputs are ignored under `dist/<platform>`. Web uses a single-page export; a host must serve `index.html` for application paths. Exports prove bundle compilation only. They do **not** prove native simulator/emulator launch or native UI behavior.

## Internal builds

`eas.json` only defines internal development/preview and iOS simulator builds. There is no public App Store profile. On macOS or an authorized EAS account, configure the project's OAuth clients and native signing first, then create an internal build. Do not submit to the public App Store under the Google-only MVP. Public distribution needs a documented applicable education exception or an Apple-compliant equivalent sign-in option.

Windows native build verification used a short app checkout at `C:/c4`, JDK from Android Studio, the existing Android SDK, and official Ninja 1.13.2 downloaded separately with its GitHub release checksum verified. Set `CST_NINJA_PATH` to that binary and run `android/gradlew.bat -p android assembleRelease --no-daemon -PreactNativeArchitectures=x86_64 --init-script scripts/windows-cmake.gradle` after `npx expo prebuild --platform android --no-install`. The optional init script sets Ninja and a 240-character object-path limit across native modules. A long checkout can still exceed native tool limits.

That produces a local test artifact using the template debug signing identity. It is not a student release or a production signing configuration. Rebuild after setting the actual public API/OAuth configuration before Google sign-in verification. See [the integration evidence](../../docs/implementation/issue-4-live-verification.md) for recorded results and remaining gates.

## Extension boundary

Keep reusable UI outside `src/app` (`src/components`, `src/auth`); every file inside `src/app` is a route or layout. There is no competing `App.tsx` entry.

## Accessible components

Screens build on the shared primitives in `src/components`: `Button` (also exported from `Page.tsx` as `ActionButton`), `TextField`, `Checkbox`, `Banner`, `Dialog` and `SessionTimer`. Use them rather than styling a `Pressable` or `Modal` yourself, so focus, names, states and announcements stay consistent. Every colour comes from `src/theme/palette.ts`; `Page.tsx` `colors` maps screen roles onto it, and `tests/palette.test.ts` fails on a raw hex colour anywhere else in `src`. When a component draws a new text or control colour pair, add it to `contrastPairs` so the contrast test covers it. `border` is decorative only; control edges use `inputBorder`.

Every control shows the same focus ring (`focusStyles.ring` in `foundation.ts`): 3px of teal drawn 3px outside the control's own edge, so the page shows as a gap. The tab bar uses it through `TabButton`. A `Banner` needs a `title`: a bold lead phrase, written by the screen, that names the situation in the student's words ("You're offline."). It is the banner's text label, so there is no category word such as "Error". An optional sentence follows it. Warnings and errors use role `alert`; information and success use role `status`. `SessionTimer` shows "mm:ss remaining", is named "<n minutes> remaining" for screen readers, says "<n minutes> remaining." politely at each threshold (5 and 2 minutes by default, settled by #32) and nothing at zero. The practice screen says "Time is up. The session has ended.", once (#253, `specs/032-text-session/ui.md`).

The visual layer (#58) sits on top: type, spacing, radii, shadows and layout tokens in `src/theme`, original icons and the client avatar in `src/components/icons`, screen pieces in `src/components/presentation` and report pieces in `src/components/report`. The [component usage guide](../../docs/design/figma-reference/components.md) lists each one with its reference captures, consuming Issue and props. DM Sans and Manrope load from the app bundle (`src/theme/fonts.ts`), never from the web; if they fail to load within 3 seconds the app uses system fonts. Their SIL Open Font License texts are in `assets/fonts/`. `react-native-svg` and `expo-font` are native modules, so rebuild iOS and Android dev clients after installing.

`npm test` runs two Jest projects. `native` holds the route and component tests (React Native Testing Library). `web` runs `tests/web/**` under `jest-expo/web` in jsdom: it renders the primitives with `react-dom`, checks every state with axe-core (WCAG 2.2 A/AA plus best practice; colour contrast is left to the palette test), and drives Tab, Shift+Tab, Enter, Space and Escape through `tests/web/support/dom.ts`. To run one: `npx jest --selectProjects web`.
