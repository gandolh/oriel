# Task 35: The page says why a terminal won't come back

**Depends on:** none.

**Builder:** Sonnet: one error branch on the server, one check on the page, and their tests.

**Before you start:** run `brief-board guide`.

Filed 2026-12-23 by the third improvements sweep over the estate's repos. The code was read again before filing. Line
numbers are from that day.

## Context

A terminal that can never come back says "Lost the connection to Oriel. Trying again in 10 s…" for ever, while the
corner of the same page says "Oriel is up and Rex is ready". It happens when the session is gone, and when the page's
sign-in no longer holds.

**The session is gone.** When Rex restarts without the session, `session.attach` or `data.connect` answers with a 404.
`server/src/domain/rex/data-stream.ts:246` ends the stream as an error, and
`server/src/features/viewers/hub.ts:98-104` closes every viewer with 4001, which tells the page to try again. Measured
against the fake Rex: the open viewer and the next four all closed with 4001, and the page was still trying after 30
seconds. Each try calls Rex and writes a warning to the log. A block that closes while Oriel watches gets 4000 and
"This block closed."

**The sign-in ended.** A socket refused with 401 reaches the page as a plain drop, so both sockets try again for ever.
The health check is an open route, so it never fails. After the secret was changed and Oriel restarted, which is the
documented way to end every sign-in, an open page still said "Trying again" 25 seconds later. The 5 second poll that
used to notice went away with task 20.

**A needless reload.** `web/src/features/health/HealthStatus.tsx:11` and `web/src/features/health/useHealth.ts:10`
tell the owner to reload the page once Rex or Oriel is back. The page finds both by itself, and a reload loses the
text in the message box.

## Decisions

All settled. None is open.

- **A 404 from `session.attach` or `data.connect` ends the stream as `block-closed`**, so viewers get 4000 and the
  page shows "This block closed." and stops. The status decides, not the code, because Rex has three codes for it.
  Every other refusal stays 4001.
- **When the events socket drops, the page asks `GET /api/session`.** "Not signed in" goes through the same listeners
  as a 401 and shows the sign-in screen. No answer changes nothing. Only the events socket asks, since it is open on
  every signed-in page.
- **A page on the sign-in screen asks again when it comes back to the front.** Today an old tab recovers by itself
  after the owner signs in from a new one, and that must keep working.
- **The two health lines lose their "then reload the page".** Their other words stay.

## Files you OWN

- `server/src/domain/rex/data-stream.ts` and its test, `server/src/features/viewers/routes.test.ts`
- `web/src/lib/api.ts`, `web/src/features/sessions/useSessions.ts`, `web/src/features/access/useAccess.ts`,
  `web/src/features/health/`, and their tests
- `corpus/wiki/viewers.md`, `corpus/wiki/terminal.md`, `corpus/wiki/access.md`

## Files you must NOT touch

- `server/src/plugins/access.ts`, `server/src/lib/credentials.ts`, `web/src/features/terminal/`

## What to do

1. Write a route test: a live viewer, then the fake Rex forgets its clients, drops, and answers `session_not_found`.
   Do the same with `data.connect` answering 404.
2. Change `freshStepFailed`. Two tests in `data-stream.test.ts` pin the old ending for a 404: change them, and add one
   for a refusal with another status.
3. Add the check on the events socket's drop, and the second look from the sign-in screen.
4. Change the two lines and the wiki's close code table.

## Acceptance

- In both route tests the open viewer and a new one close with 4000. A refusal with status 500 still closes with 4001.
- A page whose events socket drops while `/api/session` answers `signedIn: false` shows the sign-in screen. While that
  request fails, the page stays as it is.
- On the sign-in screen, coming back to the front with `signedIn: true` opens the page.
- `npm run check` exits 0. Deploy step: `npm run service:update`, the owner's.

## Outcome (2026-12-24)

- A 404 from `session.attach` or `data.connect` ends the stream as `block-closed`, so viewers get 4000. A drop of the events socket asks `GET /api/session` (`checkSignIn` in `web/src/lib/api.ts`), and the sign-in screen asks again when shown or focused. The two health lines lost their reload advice.
- Acceptance: each line is a test (both route tests close the open and a new viewer with 4000, a 500 closes with 4001). Each rule was broken once and a test failed. `npm run check` exit 0.
- One test changed with the behaviour: `useAccess`'s "asks nothing when a tab that owes no retry becomes visible" was on the sign-in screen, which now asks. It runs on a signed-in page instead.
- Not done: no restart of the real Rex and no changed secret on a running page.
- Owner step: `npm run service:update`.
