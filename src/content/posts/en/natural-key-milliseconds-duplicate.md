---
title: "A few milliseconds past the dedupe key: how a replayed event saved the same visit twice"
description: "One visit was occasionally saved as two sessions, and once a finished visit stayed 'Here now' for 23 hours. The natural key on start time couldn't stop duplicates that differed by a few ms."
date: 2027-01-01
lang: en
translationKey: natural-key-milliseconds-duplicate
tags: ["StayLog", "Idempotency", "Event processing", "Testing"]
---

StayLog detects when you arrive at and stay in places you've registered, using background location, and gives you an attendance "stamp" for the day. The app sends an `enter` event when you arrive, a location check (`tick`) about every two minutes while you stay, and an `exit` when you leave. The server turns these into visits (sessions) that it opens and closes.

Mobile networks are unreliable, so events sit in an outbox on the device and are retried whenever a response goes missing. That means the server must give the same result no matter how many times it receives an event. This post is about that promise breaking by a few milliseconds.

## The problem

Every now and then, a single visit was stored as two sessions: four cases in production and one in staging. Most were just a harmless copy next to an already-closed visit. One was worse: a visit to a gym ended normally, but next to it sat a duplicate that **never closed**, so the home screen showed "Here now" for 23 hours until the midnight cleanup job swept it.

## The cause

Deduplication relied on a natural key. A session with the same user, place and start time was inserted only once (`ON CONFLICT DO NOTHING`), and closes and corrections were guarded by conditions like "only while still open." That handles the case where an identical request arrives twice.

The catch: a session's start time isn't always the `enter` time. On arrival, the app sends `enter` and the first `tick` almost together. If the `tick` reaches the server first, the server sees an in-radius tick with no open session and opens the visit **at the tick's time**, a few ms after the enter.

Then this happens:

1. The tick arrives first; a session opens at 10:00:00.013.
2. The user stays, leaves, and the session closes.
3. The outbox re-sends the `enter` (10:00:00.000) whose response it never saw.
4. There's no open session, so the server opens a new one. The start differs by 13 ms, so the natural key differs too.

If the paired `exit` is replayed in the same batch, you get a closed duplicate. If only the `enter` is replayed, you get an open phantom. The real gaps were 9, 13, 25 and 70 ms.

The tick path already had a floor: a tick could only reopen a visit after the last closed session there. The enter path had no such check.

### Why our tests missed it

Every rule change was re-checked against the last 30 days of real events, but that tool fed each session's events to the engine **as a single batch**. Inside one batch, events are sorted by time, so the replayed `enter` lands exactly where it belongs and nothing goes wrong. The bug only lives between "a session closed in an earlier batch" and "a replay arriving in a later one," so it never reproduced.

## The fix

One new rule: if there's no open session at the place and the incoming `enter` falls inside an already-closed session's window `[start − 150 s, end)`, open nothing.

```ts
const REPLAY_ENTER_SLACK_MS = 150 * 1000;

function isReplayOfClosedVisit(t: number, closed: { start: number; end: number }[]) {
  return closed.some(
    (s) => t >= s.start - REPLAY_ENTER_SLACK_MS && (t < s.end || t === s.start),
  );
}
```

The edges were chosen on purpose:

- **Why 150 seconds?** If even the first tick is lost, the next one comes about two minutes later and the session opens then. So the window is one tick interval plus slack. Any genuinely separate visit it could swallow would have to start and end within 150 seconds, far below the 10-minute stamp threshold.
- **An `enter` at or after the end is a new arrival.** Leaving and coming back must still count.
- **Zero-length cleanup sessions** (start = end) still match their own `enter` at the same instant.

The server looks up closed sessions for the relevant time range only when a batch contains an `enter`, and passes them into the decision function, which stays pure and easy to test.

Tests cover both sides. What must be blocked: the real 13 ms replay, and the case where the first tick was lost and the visit opened two minutes later. What must be preserved: a real return 30 minutes after the recorded visit still opens and earns its stamp, and an `enter` exactly at the recorded end opens a new session.

We also built a second replay tool. It feeds raw events back **in the same request batches and order the server actually received them**, and simulates the grace-finalize and midnight sweep jobs in between. Over 30 days of production data, the new rule changed three visits, all of them duplicates, and zero stamp dates.

## What I learned

- **A natural key only blocks identical values.** When the same real-world event is recorded through different paths, the keys drift apart. If start time is your key, you need to know which event that time came from.
- **Think about idempotency per fact, not per request.** The question isn't just "what if the same request comes twice?" but "what if part of something already handled shows up later on its own?"
- **A guard that exists on only one path points to a hole on another.** Applying the tick path's floor to the enter path would have prevented this from the start.
- **A reproduction tool must respect real arrival order.** Tests that sort data and feed it in one go are structurally blind to bugs about events arriving out of order.
