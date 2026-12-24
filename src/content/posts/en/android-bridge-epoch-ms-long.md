---
title: "Why an Android widget kept getting a start time of 0: reading numbers across a web bridge"
description: "A Capacitor app's Android home widget reset to 'not recording' every time the app opened. The cause: a JSON integer larger than Integer.MAX_VALUE becomes a Long."
date: 2026-12-24
lang: en
translationKey: android-bridge-epoch-ms-long
tags: ["StayLog", "Capacitor", "Android", "Widgets"]
---

StayLog is a Next.js web app wrapped in Capacitor, with native plugins for the parts that need the OS, such as location and widgets. Its home screen widget shows where you are and how long you've been there.

## The problem

On Android, the home widget said "not recording" while a visit was being recorded. The app's home screen clearly showed "staying", but the widget sat in its idle state.

I first found a different cause. If you arrived at place B during place A's exit grace period, the native code turned the widget off when A's grace period ended, without checking which place it was showing. I fixed that and installed the build in the test environment, but the symptom remained, even with no A→B move involved.

## The cause

Every time the app opens, the web layer passes the visit state from the server to the native side to refresh the widget:

```ts
pushWidgetState({
  trackingActive: true,
  placeName: "Gym",
  startedAtMs: session.startedAt, // e.g. 1797466889617
});
```

The Android plugin read it like this:

```java
Double startedAt = call.getDouble("startedAtMs");
long startedAtMs = startedAt != null ? startedAt.longValue() : 0L;
```

`getDouble` always returned `null`. Arguments from the web go through JSON and are parsed by org.json, which makes a whole number an `Integer` if it fits (up to about 2.1 billion) and a `Long` if it doesn't. Capacitor's `getDouble` returns a number only for `Double`, `Float` or `Integer`, and `null` for a `Long`.

Epoch milliseconds passed `Integer.MAX_VALUE` in late January 1970. So the start time was always `0`, and the widget, which draws "staying" only when it has a start time, was reset to idle on every app open. The exit time and grace end time were dropped the same way. Meanwhile the 10-minute dwell threshold (600000 ms), read in the same function, fit in an `Integer` and worked. Same getter, different outcome depending on the value, so reading the code didn't reveal it.

## Why it hid for almost five months

It had been like this since the Android widget shipped at the end of July. On arrival, native code wrote the start time directly as a `long`, so the widget looked right. It only broke later, when the user opened the app and the web layer sent the state again. On real devices I only checked the moment right after arrival, and no test or log showed what type a web value became on Android.

## The fix

A helper that reads any bridged number as a `long`:

```java
public final class JsNumber {
  public static Long asLong(Object v) {
    return v instanceof Number ? ((Number) v).longValue() : null;
  }
}

Long startedAt = JsNumber.asLong(call.getData().opt("startedAtMs"));
```

Any `Number` is accepted; strings and missing values give `null`. The tests cover the case to catch (epoch ms arriving as a `Long`) and the cases to keep (small integers, decimals). In the test environment, the widget now keeps its place and timer after the app opens.

## What I learned

- **Numbers change type when they cross a bridge.** JavaScript has one number type, but after JSON and Java a value becomes an `Integer`, `Long` or `Double` depending on its size. Be careful with large integers like timestamps and IDs.
- **Turning `null` straight into a default `0` hides failures.** Tell "missing" apart from "couldn't read", and log the latter.
- **If several paths write to one surface, check each of them.** Both native and web code wrote to the widget, but I only checked the native side.
- **If the fix didn't fix it, there may be more than one cause.** The first bug was real, but checking again on a real device after fixing it is what turned up the second.
