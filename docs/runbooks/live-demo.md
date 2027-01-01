# Live demo on the dev web app

Use this before you record an update video. It brings the dev web app to the same demo-ready state
every time: a signed-in, approved synthetic student, warm services and live persona replies. It uses
synthetic data only (#186).

**Rules.** Never use a real student account or real student data. Never bypass the approval gate, and
never seed or script an `access/*` record. Only the owner approves an account (POLICY AGT-6). If any
step here asks for something else, stop and fix this runbook instead.

## 1. Where the demo runs

| What | Where |
|---|---|
| Web app | <https://casestudy-tech-dev-2e03d0.web.app> (Firebase Hosting, dev project `casestudy-tech-dev-2e03d0`) |
| Accounts and session services | Cloud Run in `us-central1`, reached only through the gateway `https://accounts-7tnmor5w.uc.gateway.dev` |
| Persona model | Gemini on Agent Platform, `us` multi-region (`persona_model` in `infra/session-grading/main.tf`) |

Merging into `dev` deploys nothing. The services run what was last merged into `staging` (the
owner's promotion, [ci-deploy.md](ci-deploy.md)). Before a recording day, check that the last
`staging` deploy run in GitHub Actions is green and came after every Issue you plan to show.

**The web app is not part of that deploy yet (#210).** CI rolls the Cloud Run services, but Firebase
Hosting changes only when the owner deploys it. Until 2026-12-12 it still served the 2026-11-22 build,
which broke sign-in once the services moved on. After every promotion that changes `apps/student`,
the owner builds the web export from the promoted commit, checks that exact build for keys and
deploys Hosting only. CI checks its own build, not this one, so deploy only if the check passes (#23):

```powershell
cd apps/student; npm ci; npm run export:web; cd ../..
python scripts/ci/check_client_vendor_free.py apps/student/dist/web
if ($LASTEXITCODE -eq 0) { firebase.cmd deploy --only hosting --project casestudy-tech-dev-2e03d0 }
```

Open the web app in one browser window with nothing else in it: no bookmarks bar, no other tabs and
**no extensions** (use a Chrome profile without them; a writing assistant drew its icon inside the
response box on 2026-12-12). Set the zoom to 100% and the window to 1280 × 800 or larger.

## 2. The demo student (once, owner-only)

The demo student is a **new throwaway Google account** with a made-up name, such as "Demo Student".
It's used only for demos (AD-5). Don't use your own account, a real student's or the #159 probe account.

1. Create the Google account in a private window, with made-up profile details. Give it a unique
   password kept in your password manager, and turn on 2-Step Verification with a passkey or an
   authenticator app (no phone number needed). An approved account can run paid Gemini sessions,
   so protect it like any other dev credential.
2. On the web app, sign in with it and choose **Request access**. The app shows **Waiting for
   approval**.
3. **Owner-only step: approve it through the normal approval gate, off camera.** Until the admin
   queue (#73) exists, that gate is the Firestore console, which lists other accounts' names and
   emails, so never record it. Open the `(default)` database in the dev project, find
   the `access/{uid}` record the request created, set `state` to `approved`, and **Save**. Nothing in
   this repository automates this step, and nothing should.
4. Choose **Check again**. The library should open. If the app shows **We couldn't check your
   access** instead, the `state` probably didn't save (that happened on 2026-12-06). Open the record
   again and check it.

The account stays approved until you deny it or delete it. Deleting the account erases its record,
and you'd approve it again. When the course's demo series ends, deny it.

## 3. Pre-flight (every recording day, about 1 minute)

Run it **right before you sign in to the web app**: it also wakes the accounts service, so Google
sign-in doesn't wait out a cold start (about 7 seconds on 2026-12-12). It checks only that the web app
answers, not which build it serves, so do the Hosting step in section 1 first.

Sign in with `gcloud auth login` as the project owner, then run this from the repository root:

```powershell
python scripts/demo_preflight.py
```

It checks the web app, accounts and session health through the gateway (it retries while a service
starts from zero), that the scenario library refuses an anonymous caller, and that your login can
read the Gemini model's catalogue entry in the `us` region. It generates nothing, costs nothing and
prints status codes only, never a token or a response body. Every line must say `PASS`.

| If this fails | Do this |
|---|---|
| `session service` or `accounts service` | Wait a minute and rerun. If it fails again, open the service's logs in Cloud Run, or roll back per [ci-deploy.md](ci-deploy.md#rollback). |
| `scenario library route` says 404 | The deployed gateway is older than the library. Promote `dev` to `staging` first. |
| `scenario library route` says `STOP` | The library answered without sign-in. Don't record. Treat it as a security incident. |
| `Gemini` says 401 or 403 | Run `gcloud auth login` as the project owner and rerun. |
| `Gemini` says no answer or 5xx | Check <https://status.cloud.google.com>. If Agent Platform is down, record with the backup slides. |

Then **check by eye, signed in as the demo student:** the library shows exactly **two** scenario
cards, the routine intake and the resistant client. The crisis scenario is off for the MVP (CD-6). Three
cards mean the deployed version is older than #183: promote first.

## 4. Warm up (untimed, before you press record)

The services scale to zero, and a cold start takes about 13 seconds. Warm them up off camera:

1. Open a scenario, go through preparation and start a **text** session.
2. Send one short student turn, for example "Hi, I'm glad you came in today." Wait for the client's
   reply. That reply proves the whole path works: gateway, session service and Gemini.
3. End the session and wait for the feedback report (15–30 seconds; the grading service may start
   from zero too). A report proves grading works. "We couldn't prepare your feedback" means it
   doesn't: stop, and run G9 in [session-grading-deploy.md](session-grading-deploy.md) 6.2.
4. Choose **Start a new practice** to get back to the library. Then reset (section 5).

## 5. Reset between takes

Each take starts from the library, with no session in progress.

1. If a session is open, choose **End session** and confirm. Don't just close the tab in the middle
   of a take.
2. Go back to the library **with the app's own controls**: **Return to scenarios**, **Start a new
   practice**, or the **Library** tab. **Never reload the page or type a URL**: the web app keeps
   the sign-in in memory only (#104), so a reload signs you out and you'd sign in again on camera.
   The report screen also asks before you leave, because written feedback isn't saved.
3. Check that the library shows two scenarios and no banner.

The app asks the server not to keep transcripts (`save_transcript` is `false` in
`apps/student/src/session/sessionApi.ts`), so a take leaves no transcript behind.

## 6. Demo steps and backup slides (Update #3)

Show the steps in this order. It's the roadmap order on the deck. Each step has a hidden backup slide
named **"Backup: <step>"** in the deck's appendix. If a step fails live, say so in one sentence,
switch to its backup slide, then come back to the browser for the next step.

| # | Step | Issue | On the dev web app today |
|---|---|---|---|
| 1 | The library shows two scenarios | #183 | Live |
| 2 | Preparation, then start a text session | #29, #32 | Live |
| 3 | Conduct warning, then termination without a score | #33 | Live. Two demeaning lines aimed at the simulated client: the first shows "Please keep language respectful", the second ends the session with "No score was generated or saved" |
| 4 | A new session, ended normally | #32 | Live (the dry run used the resistant client) |
| 5 | Grading of the completed session | #35, #36, #68, #213 | Live: "Ending session…" for 15–30 seconds. Once #228 is promoted and Hosting is redeployed, the waiting screen "A moment for reflection." shows instead |
| 6 | The feedback report | #38 | Live: written feedback with cited turns; no score (#47 deferred) |
| 7 | A voice session: speak, see what was heard, hear the reply | #219, #43, #44 | Live on the web once #219 is promoted and Hosting is redeployed: **Start voice practice**, allow the microphone, speak, pause about a second, and the reply plays after about 6 s (PA-2). Use a headset or a quiet room. Before #219 is deployed, the same button shows "Voice practice isn't available yet." with **Continue in text**. The mid-session recovery (#44) stays on its backup slide |
| 8 | In a terminal: the safeguard test set | #48 | Run it locally. The calibration runner (#47) is deferred to Post-MVP, so don't show it |

For step 8, open a fresh terminal before you record: clear its history, sign in to gcloud and run
the pre-flight beforehand, and never print environment variables, `.env` files or credentials on
screen.

Update this table whenever one of these Issues merges and is promoted. Before recording, do one dry
run of the whole table that follows only this runbook.

### Sample scores in score history (#224, owner-only, off camera)

Live grading writes no numbers until #47, so the demo student's **Score history** is empty. To show
how it will look, seed a few sample scores before the demo and remove them afterwards. Each one is
labeled **"Sample · not a real session"** on screen, so nobody reads it as real grading. It needs #41
and #224 promoted and Hosting redeployed (section 1).

You need the demo student's uid: it's the id of their `access/{uid}` record (section 2, step 3).
Never paste it into a recording, a slide, an Issue or the command line: the tool asks for it at a
hidden prompt, so it never lands in the terminal's history. Use a separate terminal from the one you
record step 8 in.

1. Sign in for Application Default Credentials as the project owner:
   `gcloud auth application-default login`.
2. **Before the demo**, from `services/grading`:

   ```powershell
   uv run python tools/sample_scores.py seed --project casestudy-tech-dev-2e03d0
   ```

   Type the uid at the prompt. It prints "Seeded 4 sample scores, each labeled as sample data." It
   writes only in the dev project, only for an approved account, and refuses to seed twice.
3. **Check by eye, off camera, signed in as the demo student:** Score history shows four sessions,
   and **every** row shows "Sample · not a real session". If any row has no label, the web app is
   older than #224: run `remove` (step 4) now and don't show score history.
4. **After the demo:**

   ```powershell
   uv run python tools/sample_scores.py remove --project casestudy-tech-dev-2e03d0
   ```

   It deletes only records marked as samples, never a real score, and prints how many. Score
   history then shows "Your score history will appear here".
5. Revoke the credentials: `gcloud auth application-default revoke`.

If `seed` prints anything else, run `remove`, then don't show score history: say in one sentence
that scores arrive with #47 and move on. Run `remove` **before** you deny the demo account at the end
of the series (section 2), because it refuses an account that isn't approved.

## Dry runs

| Date | Deployed `staging` commit | Steps reached live | Evidence |
|---|---|---|---|
| 2026-12-12 | `4675255` (#215) | 1–6; 7 as the voice-unavailable fallback; 8 not run. Account: the dev identity, at the owner's choice; record with the Demo Student | GIFs on the `pr-media` branch: [steps 1–6](https://github.com/sandythomas1/Case-Study-Tech/blob/a1871e4fad40809c0ce77e31a1d436d501dc962b/186-live-demo-dry-run/186-live-demo-dry-run-2026-12-12.gif?raw=true), [step 7](https://github.com/sandythomas1/Case-Study-Tech/blob/00072680aa19fda8302d4c2ae9c40df53e1b37b2/186-live-demo-dry-run/186-step7-voice-unavailable-2026-12-12.gif?raw=true) |

What the first dry run found, all fixed or tracked:

- The web app was three weeks old, because CI never deploys Hosting. Fixed by an owner deploy; #210 automates it.
- Live grading failed on every session: the model's `thoughtSignature` field. Fixed by #213, with the G9 check.
- The sign-in Preview banner was out of date. Fixed by #211.
- This runbook said a reload keeps you signed in. It doesn't (section 5).
