---
title: "Judging attendance from background location: let the server decide"
description: "When the OS suspends your app and exit events go missing, client-side logic breaks. How StayLog, a location-based auto check-in app, moved its attendance decisions from the client to the server."
date: 2026-12-21
lang: en
translationKey: server-truth-background-location
tags: ["StayLog", "Capacitor", "Background location", "Architecture"]
---

StayLog stamps your attendance for the day when you stay within the radius of a place you registered for a set time (10 minutes by default). Register the gym, a class, or a library you want to keep going to, and the record builds itself without any manual check-in.

The first version was simple. The app read the location, checked whether it was inside the place, ran a timer, and stamped after 10 minutes. It worked with the screen on. Real users, though, keep their phones in their pockets, and that is where the problems started.

## What happened in the background

Almost every issue found on real devices came down to one thing: the app was not alive when it thought it was.

- **iOS suspends a backgrounded app within seconds.** The exit grace timer running inside the app froze, so sessions stayed open for hours after the user had left.
- **Exit events get lost.** If the network drops or the app is killed, the exit never reaches the server and the session stays open forever.
- **Events arrive out of order.** A late exit from a previous visit once closed a visit that had just started.
- **Passing by earns a stamp.** If you judge by time alone, sitting at a red light inside the radius counts as a stay.

As long as the client made the decision, fixing one of these made another one break on a different path, because the app itself cannot know when it will be woken up.

## Moving the decision to the server

So I split the roles again. The rule is: **the app reports what it observed, and the server decides.**

```
[Native iOS/Android]  enter · tick (proof of presence during a visit) · exit_pending
        │  sent directly + an in-app offline queue (resent; duplicates handled idempotently)
        ▼
[Server /api/events]  store events → a pure-function planner recomputes sessions
        │
        ├─ cron (every minute): finalize exits whose grace period has ended
        └─ cron (daily, 00:10 KST): clean up sessions that never got an exit
```

- **App**: sends entries, periodic proof of presence during a visit (ticks), and exit candidates (`exit_pending`). Without a network, events wait in a queue and are resent. The server handles them idempotently, so the same event arriving twice gives the same result.
- **Server**: a **pure function** recomputes sessions from the events. The same input (events and current sessions) always gives the same output (session changes), which makes it easy to test and lets me replay past data through it.
- **Grace on the server's clock**: when the app detects an exit, it does not close the session; it only sends `exit_pending`. The server stores that time, and if no re-entry evidence arrives within 10 minutes, a cron job closes the session **at the time the exit was detected**. iOS can suspend the app, but it cannot stop the server's clock.
- **Only the server confirms and notifies**: stamps and the "stamped" push notification come only from the server's decision. What the app shows is an estimate.

## Priorities for when rules collide

Rules kept growing after the move. A rule added to block pass-bys started rejecting real stays, so I first decided which principle wins in a conflict.

1. **Location and time records must agree.** Never credit time beyond the span the user was actually there.
2. **No stamp for passing by.**
3. **Never lose a real stay.** Even with thin evidence, confirm by time unless there is counter-evidence.
4. **Battery and privacy.** No route coordinates are stored; presence ticks keep only a distance, not coordinates.

I also settled on "strict to enter, generous to leave": entry is judged against the attendance radius, exit against a wider geofence, so an indoor GPS jump that briefly reads "outside" does not end the visit.

## Before changing a rule, re-judge the last 30 days

The biggest lesson: changing a decision rule is riskier than it looks.

To block drive-through stamps, I added a rule that rejected a visit if the user was moving at the moment of exit. It blocked pass-bys well. But a later audit of 30 days of production data found it had **rejected three real stays: 275 minutes at a judo gym, 99 minutes of boxing, and a 13-minute class.** The rule had generalized the motion at the moment of leaving to the whole visit. I changed it so settled presence evidence after arrival exempts a visit, and confirmed the three visits retroactively.

Since then, every change to the decision logic goes through these steps:

- **Re-judge 30 days of production data (backtest)**: replay the last 30 days of events with the new rule, and ship only if **zero** real stays flip from confirmed to rejected. One change that tightened the presence evidence threshold shipped after confirming that 0 of 129 confirmed stays changed.
- **Test both sides**: every change gets tests for the pass-bys it must block and for the real stays it must keep.
- **Shadow mode**: backtests have limits. Two days after that change, a kind of visit that did not appear in the past 30 days (a piano lesson of about 80 minutes with poor indoor positioning) was rejected by the new threshold. Past data cannot show situations that never happened in the past. So new criteria with little data now run in shadow mode for one to four weeks, logging what they would decide without affecting results, before they are switched on.

## Takeaways

- Design background location around "the app does not know when it will wake up." Let the app observe, and keep decisions and time calculations on a server whose clock never stops.
- A decision engine written as a pure function is easy to test and easy to replay against past data.
- When adding rules, set priorities first, re-judge with production data, and watch whatever you still cannot know in shadow mode.

Next, I will write about the decision log I built to trace results after the fact, so "why didn't I get a stamp?" can be answered from data.
