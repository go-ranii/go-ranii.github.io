---
title: "Blank space after the keyboard closes: when scrollTop overshoots in an iOS app WebView"
description: "In an iOS app WebView, attaching a photo while writing a post left an empty area at the bottom of the screen. The WebView grew as the keyboard went down, and the scroll position wasn't corrected."
date: 2026-12-30
lang: en
translationKey: ios-webview-keyboard-blank-space
tags: ["iOS", "WebView", "Scrolling", "Mobile web"]
---

Some screens in a community app I work on are rendered by a WebView inside the native app. The post editor is one of them. When you attach a photo while writing, the editor scrolls automatically so the newly added photo list sits in the middle of the screen.

This post is about fixing the blank space that kept showing up after that automatic scroll.

## The problem

It only happened on iOS. If you were typing the body of a post (keyboard up) and attached a photo, then once the keyboard went down an empty, content-free area stayed at the bottom of the screen. A single swipe made it disappear and everything looked normal again.

Nothing was functionally broken, but when half your editor suddenly looks empty, it feels like something went wrong. It didn't reproduce on Android or in mobile Safari.

## The cause

In an iOS app WebView, the keyboard showing or hiding can **resize the WebView frame itself**. When the keyboard comes up, the visible height shrinks; when it goes down, it grows back. Anything sized with `100vh` changes along with it.

When a scroll container grows, the maximum scroll offset (`scrollHeight - clientHeight`) shrinks. Normally the current `scrollTop` should be pulled back into that range. WebKit didn't do that right away here. The scroll position was left past the end of the content, and the overshoot showed up as blank space. The browser only cleaned it up on the next scroll.

Attaching a photo made this almost guaranteed. Right after the attachment, the code blurred the input (keyboard goes down), waited a moment, then called `scrollIntoView` on the photo list. The problem was that "a moment" was a fixed delay. If the scroll ran before the keyboard had fully gone, the target position was computed **against the smaller viewport**. A moment later the frame grew, and that position was now beyond the scrollable range.

## The fix

Two changes: a safety net that pulls an overshooting scroll position back into range, and a change in ordering so the scroll happens only after the viewport has settled.

### 1. Clamp scrollTop whenever the size changes

On screens with a scroll container, listen for `resize` and, if `scrollTop` is past the maximum, set it to the maximum. At the moment the `resize` event fires, the new size may not be in the layout yet, so check once more on the next frame.

```ts
function clampScroll(el: HTMLElement) {
  const max = Math.max(el.scrollHeight - el.clientHeight, 0);
  if (el.scrollTop > max) el.scrollTop = max;
}

function watchScrollOverflow(el: HTMLElement) {
  const onResize = () => {
    clampScroll(el);
    requestAnimationFrame(() => clampScroll(el)); // again, after layout
  };
  window.visualViewport?.addEventListener("resize", onResize);
  window.addEventListener("resize", onResize);
  return () => {
    window.visualViewport?.removeEventListener("resize", onResize);
    window.removeEventListener("resize", onResize);
  };
}
```

It listens on both `visualViewport` and `window` because which one fires depends on the environment.

### 2. Wait for the size to stop changing, not for a fixed time

The automatic scroll now runs only once the viewport size has been stable for a short while. A `resize` means the size is still changing, so the timer restarts from the last one. In the real code, about 100 ms without changes counted as "done".

There's an easy case to miss: if the keyboard was never up, no `resize` arrives at all. So there's also an upper bound (600 ms); if nothing happens by then, it just runs.

```ts
function afterViewportSettles(run: () => void, quietMs = 100, maxMs = 600) {
  const vv = window.visualViewport;
  let quietTimer: ReturnType<typeof setTimeout> | undefined;

  const cancel = () => {
    clearTimeout(quietTimer);
    clearTimeout(maxTimer);
    vv?.removeEventListener("resize", onResize);
  };
  const fire = () => {
    cancel();
    run();
  };
  const onResize = () => {
    clearTimeout(quietTimer);
    quietTimer = setTimeout(fire, quietMs); // restart from the last resize
  };

  vv?.addEventListener("resize", onResize);
  const maxTimer = setTimeout(fire, maxMs); // for when no resize ever comes

  return cancel; // cancel if the component goes away
}
```

The photo-attach code now calls `scrollIntoView` inside this helper and calls the returned `cancel` from the effect's cleanup. The scroll is computed against the enlarged viewport, and if the position still ends up off, the clamp from step 1 pulls it back.

## What I learned

- **In an iOS app WebView, the keyboard is a layout change.** Unlike mobile Safari, where it can overlay the page, it may actually resize the frame. Any code that scrolls or measures positions while the keyboard is moving should assume that resize.
- **A fixed delay (`setTimeout(…, N)`) is not a "done" signal.** It drifts as soon as device speed or animation length changes. If there's something to wait for, wait for its changes (here, `resize`) to stop, and add an upper bound for when the signal never comes.
- **Sometimes you have to do the cleanup you expected the browser to do.** I assumed `scrollTop` would shrink on its own when the container grew, but that was deferred until the next scroll. Separate from fixing the cause, a small safety net that brings state back into range is worth having.
