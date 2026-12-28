---
title: "An auth error is not a sign-out: how one token refresh 409 wiped every geofence"
description: "A user who had been at the same place all day suddenly got a 'You've arrived' notification for it. The cause: code that read a transient token refresh conflict as 'signed out' and tore down all location tracking."
date: 2026-12-28
lang: en
translationKey: auth-error-is-not-sign-out
tags: ["StayLog", "Supabase", "Authentication", "Capacitor"]
---

StayLog detects when you arrive at and stay in places you've registered, using background location, and gives you an attendance "stamp" for the day. Each place is registered as an OS geofence, and enter/exit events go to the server, which makes the call. When you sign out, the app must stop tracking location on that device, so it clears every geofence and any in-progress visit state.

This post is about that sign-out cleanup running for a user who never signed out.

## The problem

One evening, a user who had been at the same place since 9:30 that morning got a "You've arrived" notification for that very place. The server still had the visit open from the morning, so there was no reason for a new arrival.

The event log showed nothing at all from any of that user's places between 19:00:58 and 19:24:25, about 23 minutes. In other words, the geofences had been switched off entirely. When the user opened the app at 19:24, the geofences were registered again, the OS reported "you're inside this region," and the app treated that as a fresh arrival and showed the notification.

The server ignores duplicate arrivals at the same place on the same day, so the record itself wasn't damaged. But if the user had gone somewhere else while the geofences were off, that arrival would have been missed completely.

## The cause

At 19:00:51 the server sent a silent push asking the app to re-check location. The app woke up in the background, the home screen re-rendered, and several requests went out at once. They all tried to refresh the session with the same refresh token at nearly the same moment, and the auth server rejected one of them with a 409 (concurrent refresh conflict).

The home screen's sign-in check looked roughly like this:

```ts
supabase.auth.getUser().then(({ data }) => {
  setUser(data.user); // null on error, too
});

useEffect(() => {
  if (!user) {
    clearArrivalRegions(); // drop geofences, open-visit list, visit state
    return;
  }
  syncArrivalRegions(places);
}, [user, places]);
```

When `getUser()` fails, `data.user` is `null`. Because the code never looked at `error`, "the token refresh briefly collided" and "nobody is signed in" both arrived as the same `null`, and `null` triggered the sign-out cleanup right away.

The cleanup also tries to send events that close any open visit, but with authentication failing, those requests were lost too.

## The fix

I added a small function that decides whether "no user" actually proves the device is signed out:

```ts
const GONE_CODES = new Set([
  "session_not_found",
  "session_expired",
  "refresh_token_not_found",
  "user_not_found",
]);

export function confirmsSignedOut({ user, error }: { user: unknown; error: unknown }) {
  if (user) return false;
  if (!error) return true; // no user, no error
  if (isAuthSessionMissingError(error)) return true; // no session at all
  return isAuthApiError(error) && GONE_CODES.has(String(error.code ?? ""));
}
```

Only three answers count as signed out: no user with no error, no session at all, or the auth server explicitly saying the session expired or was revoked, or the account no longer exists. A refresh conflict (409), being offline, rate limiting (429), or a server error says nothing about the account, so none of them is a sign-out.

The home screen changed in two places:

1. If `getUser()` returns `null` because of a transient error, the app ignores it. The stored session still arrives through the auth state change subscription.
2. Even when there seems to be no user, the app doesn't clean up immediately. It asks the auth server once more and clears geofences only if that answer passes `confirmsSignedOut`.

Explicit sign-out and account deletion in Settings already clean up on their own, so those stayed as they were.

The tests cover the incident as it happened (a 409 conflict), offline and 429 not being sign-outs, and the cases that must keep working: a missing or expired session is a sign-out. Since only web code changed, the fix reached every installed app version without an app update.

## What I learned

- **`null` may mean "I couldn't get an answer," not "the answer is no."** When an auth SDK reports failure as `null`, ignoring `error` makes failure and absence the same value.
- **The harder an action is to undo, the stronger the evidence it should require.** Briefly showing "please sign in" is very different from switching off all background location tracking. Destructive cleanup should run only on a confirmed sign-out.
- **An app woken in the background behaves differently.** Waking from a silent push made requests pile up at once and produced a refresh conflict you rarely see otherwise. Testing only the path where the user opens the app would never show this journey.
- **Fix the conflict and the reaction to it separately.** Removing the 409 means reworking how requests refresh the session, which is its own job, and I'm deciding on it based on how often it recurs. The urgent part was making sure that if a 409 happens again, location tracking stays on.
