# Figma reference handoff

This folder is the design handoff for the student app (Issue #57, child of #56). It pins one
approved revision of the prototype and the SDD. It maps every screen and state to a route, an owner
Issue and its control destinations.

The prototype is a design reference, not code to copy (PA-8, POLICY AGT-5). Build from the SDD
figures, these captures and the matrix. Never copy prototype markup.

## Approved revision

### Figma Make prototype

| Field | Value |
|---|---|
| Name | Interactive UI Mockup for CaseStudy Tech |
| Link | https://www.figma.com/make/liPGx5kd9Cb6LeVcHHgddH/Interactive-UI-Mockup-for-CaseStudy-Tech |
| File key | `liPGx5kd9Cb6LeVcHHgddH` |
| Kind | Figma Make file: one React app with a platform toggle (web, iOS, Android) and a reviewer panel |
| Fetched | 2026-11-30, through the Figma connector |

Make file: no Design frames or node URLs exist; revision pinned by per-file SHA-256 fetched
2026-11-30 via the Figma connector; owner approval = PR approval.

So this handoff cites no frame or node URL. It cites the prototype's own state names instead:
`Screen`, `ReviewState`, `FlowTarget` and the two dialogs. If the Make file changes later, its hashes
will no longer match this table. Then this handoff describes the older revision until someone
updates it in a new PR.

| SHA-256 | Bytes | File | Note |
|---|---|---|---|
| `5bb44b4b8e33b18cf1c7f6df2a342babf761312b116a221cb74ee9cdca0f20c9` | 46,557 | `src/App.tsx` | Every screen, state and control |
| `63e318bf628165392fda500a56124258a30d03a94d64e9767d561b0713d9dba0` | 45,112 | `src/index.css` | Tokens, type, layout, platform styles |
| `5f49dce6e6cc4b5d678cf529ef892af0ab7dfa6afb300b11ad559224019b8b05` | 232 | `src/main.tsx` | React entry point |
| `65996936fbb042915f7b74a200fcdde7e410f32a669b1ab9597cfaa4b0faddb5` | 38 | `src/vite-env.d.ts` | Type reference |
| `768eac67e6271681de61c23f1c94a6bf688607bbad2d0bccafd8f4bfe789a079` | 440 | `index.html` | Host page with Figma title and language placeholders |
| `2e6f3ba99dbd8a4d567d2f058699451326aa73e3d95fb6a9e555654a99d4f7f2` | 585 | `package.json` | Make's dependency list |
| `9a1e96d63eaccd5416b2f78ecaccf2b3a27ca71e213fa5859cf5349c66123bf9` | 556 | `tsconfig.json` | TypeScript settings |
| `2cabf93e584fce29aa6105b6e0af8d4f7d5e0e80d1b959bb183a196f97614267` | 12,741 | `vite.config.ts` | Make's build config. It needs Figma-internal files, so the local render used a minimal config instead |
| `ad7b82b711b3043a8b34cbeb3147cb6cedc8551dec4a191d38d56b91238972cf` | 2,158 | `images/8f0995fcd8f291e786576f3fd08d38c1a638ba90.png` | Blank tile. `App.tsx` does not use it |
| `618aaf0d20de503ed54bd5dcde4be8d1eb4c924fc005211968542cff0a483e6f` | 101,893 | `images/c6e0b0020fbac67d979f6e47b13b38b501fb66fe.png` | Blank tile. `App.tsx` does not use it |

The prototype source is not committed to this repo. Only its hashes and the captures are. Anyone
with access to the Make file can fetch it again and check it against this table.

### SDD v1.0

| Field | Value |
|---|---|
| Document | CSCI 5520 CaseStudy Tech Software Design Document, v1.0 (October 4, 2026) |
| Path | [`output/CSCI_5520_CaseStudy_Tech_Software_Design_Document_Final.pdf`](../../../output/CSCI_5520_CaseStudy_Tech_Software_Design_Document_Final.pdf) |
| Git blob (`git ls-files -s`) | `b420041a46dbef252b340fb998331cace3cf10d8` |
| SHA-256 | `0d44b2df819da63fc279dfb841f43c39ca108cb9bd8730f84d025098613e2192` |
| Size | 1,587,495 bytes, 20 pages |
| Sections | §6.1 Application / Experience Flow (p. 10), §6.2 Interactive UI/UX Prototype (pp. 11–17), §6.3 Design Alignment & Human Refinement (pp. 17–18) |

| Figure | Page | Shows | Captures |
|---|---|---|---|
| Fig. 2 | 11 | Main experience flow, from the prototype's flow view | 30 |
| Fig. 3 | 12 | Welcome with Google sign-in, and the scenario library | 01, 03 |
| Fig. 4 | 12 | Preparation for the crisis scenario, with the opt-in | 05, 06 |
| Fig. 5 | 13 | Voice session and text session | 10, 11, 17 |
| Fig. 6 | 14 | Feedback report for a completed session | 20, 21 |
| Fig. 7 | 15 | Crisis report with the safety override | 22 |
| Fig. 8 | 16 | Leave-report confirmation and score history | 24, 25, 26 |
| Fig. 9 | 16 | Recovery, conduct and failure states | 12, 13, 16, 19 (15, the conduct warning, is from §6.3 US-06 text only) |
| Fig. 10 | 17 | iOS library, iOS voice session, Android crisis report | `ios-03`, `ios-10`, `android-22` |

The SDD's §6.3 table maps US-01 to US-09 to these figures. The
[screen-state matrix](screen-state-matrix.md) repeats that map, adds the states the figures leave
out, and names a route and an owner Issue for each one.

## What is here

| File | Use it for |
|---|---|
| [screen-state-matrix.md](screen-state-matrix.md) | Every screen, state and dialog: SDD figure, user story, route, owner Issue, platform differences and where each control goes. Then US-01 to US-09 coverage. |
| [captures/INDEX.md](captures/INDEX.md) | 90 reference images: 30 screens and states on web, iOS and Android |
| [tokens-assets.md](tokens-assets.md) | Colors and contrast, type, spacing, focus, motion, components, icons, avatars, font licences and asset use. The primitives #24 owns. |
| [discrepancies.md](discrepancies.md) | What is approved, what is a defect, what accessibility and native changes are needed, and which assessment words are still placeholders |
| [components.md](components.md) | The theme modules and components #58 built from this handoff: reference captures, consuming Issue, props, native differences, asset provenance and the screen work still to do |

## How to use the handoff

1. Find your screen in the [matrix](screen-state-matrix.md). Check its route, owner Issue and
   control destinations.
2. Open the captures for that row on all three platforms.
3. Read [discrepancies.md](discrepancies.md) for that screen. Defects there are fixed while you
   build, not copied.
4. Take colors, type and component states from [tokens-assets.md](tokens-assets.md). Use the #24
   primitives for buttons, fields, checkboxes, banners, dialogs and the session timer.
5. Where the matrix or discrepancy log says "placeholder", build the layout now and leave the words
   or data to the contract (#59) and the owning source (the proposed `rubric/anchor-spec.v1.md`, #35, #47). You do not need to wait for
   rubric approval or calibration to start visual work.

When sources disagree, the order is: SDD v1.0, then the implementation plan, then
`docs/POLICY.md`, then this handoff, then the prototype. The report contract
(`report/report-contract.v1.md`) decides which report states exist and what data each carries.

## Things the captures cannot show

- The voice screen animates. Its status pill switches between "Client is speaking" and "Listening
  to you" every 3.5 seconds, and the avatar rings pulse. Captures 10 and 11 show both pill states
  as stills.
- Grading moves to the report on its own after 2.1 seconds. Capture 18 was taken before that.
- The timer always reads "08:42 remaining". It does not count down in the prototype.
- Sign-in, microphone access, file export and account deletion are simulated. The prototype creates
  no account and stores no data.

## Not part of the product

The platform toggle, the reviewer panel, the experience-flow page, the footer "Interactive
prototype · all content is synthetic" and every "Prototype: …" caption exist only for review. The
demo account ("Demo student", `student@example.com`) is synthetic. Do not build any of them.
