---
title: "키보드가 내려가면 생기는 빈 화면: iOS 앱 웹뷰에서 scrollTop이 범위를 넘을 때"
description: "iOS 앱 웹뷰에서 글을 쓰다 사진을 첨부하면 화면 아래에 빈 영역이 남았습니다. 원인은 키보드가 내려가며 웹뷰가 커지는 동안 스크롤 위치가 정리되지 않는 것이었습니다."
date: 2026-12-30
lang: ko
translationKey: ios-webview-keyboard-blank-space
tags: ["iOS", "WebView", "스크롤", "모바일 웹"]
---

커뮤니티 앱의 일부 화면은 네이티브 앱 안의 웹뷰로 그립니다. 게시글 작성 화면도 그중 하나입니다. 제목과 본문을 입력하다가 사진을 첨부하면, 방금 추가한 사진 목록이 화면 가운데로 오도록 자동으로 스크롤합니다.

이 글은 그 자동 스크롤 뒤에 화면 아래쪽이 비어 버리던 문제를 고친 이야기입니다.

## 문제

iOS에서만 생기는 증상이었습니다. 본문을 입력하던 중(키보드가 올라온 상태) 사진을 첨부하면, 키보드가 내려간 뒤 화면 하단에 콘텐츠가 없는 빈 영역이 남았습니다. 손가락으로 한 번 스크롤하면 그제야 빈 영역이 사라지고 정상으로 돌아왔습니다.

기능이 망가진 건 아니지만, 글을 쓰다가 화면 절반이 비어 보이면 사용자는 "뭔가 잘못됐다"고 느낍니다. Android와 모바일 사파리에서는 재현되지 않았습니다.

## 원인

iOS 앱 웹뷰는 키보드가 오르내릴 때 **웹뷰 프레임 자체가 리사이즈됩니다.** 키보드가 올라오면 보이는 높이가 줄고, 내려가면 다시 커집니다. CSS의 `100vh`로 잡은 영역도 같이 바뀝니다.

스크롤 컨테이너가 커지면 스크롤할 수 있는 최대치(`scrollHeight - clientHeight`)는 줄어듭니다. 정상이라면 현재 `scrollTop`도 그 최대치 안으로 줄어들어야 합니다. 그런데 WebKit은 이 시점에 `scrollTop`을 바로 줄여 주지 않았습니다. 결국 스크롤 위치가 콘텐츠 끝을 넘어선 상태로 남고, 넘어선 만큼이 빈 영역으로 보였습니다. 다음 스크롤이 일어나야 브라우저가 위치를 정리했습니다.

사진 첨부가 이 상황을 거의 확실하게 만들었습니다. 첨부 직후 코드는 입력 필드의 포커스를 풀고(키보드가 내려감), 잠깐 기다렸다가 사진 목록으로 `scrollIntoView`를 호출했습니다. 문제는 그 "잠깐"이 고정된 지연 시간이었다는 점입니다. 키보드가 다 내려가기 전에 스크롤이 실행되면, **작은 뷰포트를 기준으로** 스크롤 위치가 계산됩니다. 그 직후 프레임이 커지면서 그 위치는 스크롤 가능 범위를 넘어서게 됩니다.

## 해결

두 가지를 했습니다. 하나는 이미 범위를 넘은 스크롤 위치를 되돌리는 안전망이고, 다른 하나는 애초에 뷰포트가 안정된 뒤에 스크롤하도록 순서를 바꾸는 것입니다.

### 1. 크기가 바뀌면 scrollTop을 직접 범위 안으로 되돌리기

스크롤 컨테이너가 있는 화면에서 `resize`를 듣고, `scrollTop`이 최대치를 넘었으면 최대치로 맞춥니다. `resize` 이벤트 시점에는 새 크기가 아직 레이아웃에 반영되지 않았을 수 있어서, 한 프레임 뒤에 한 번 더 확인합니다.

```ts
function clampScroll(el: HTMLElement) {
  const max = Math.max(el.scrollHeight - el.clientHeight, 0);
  if (el.scrollTop > max) el.scrollTop = max;
}

function watchScrollOverflow(el: HTMLElement) {
  const onResize = () => {
    clampScroll(el);
    requestAnimationFrame(() => clampScroll(el)); // 레이아웃 반영 후 한 번 더
  };
  window.visualViewport?.addEventListener("resize", onResize);
  window.addEventListener("resize", onResize);
  return () => {
    window.visualViewport?.removeEventListener("resize", onResize);
    window.removeEventListener("resize", onResize);
  };
}
```

`visualViewport`와 `window` 양쪽을 다 듣는 이유는 환경에 따라 어느 쪽 이벤트가 오는지 다르기 때문입니다.

### 2. "고정 시간 대기" 대신 "크기 변화가 멎을 때까지 대기"

자동 스크롤은 뷰포트 크기가 일정 시간 변하지 않을 때 실행하도록 바꿨습니다. `resize`가 들어온다는 건 아직 크기가 변하는 중이라는 뜻이니, 마지막 `resize`부터 다시 시간을 셉니다. 실제 코드에서는 약 100ms 동안 변화가 없으면 끝난 것으로 봤습니다.

여기서 빠뜨리기 쉬운 경우가 있습니다. 키보드가 애초에 올라와 있지 않았다면 `resize`가 한 번도 오지 않습니다. 그래서 최대 대기 시간(600ms)을 따로 두고, 그때까지 아무 일도 없으면 그냥 실행합니다.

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
    quietTimer = setTimeout(fire, quietMs); // 마지막 resize 기준으로 다시 센다
  };

  vv?.addEventListener("resize", onResize);
  const maxTimer = setTimeout(fire, maxMs); // resize가 안 오는 환경 대비

  return cancel; // 컴포넌트가 사라지면 예약 취소
}
```

사진 첨부 쪽에서는 `scrollIntoView`를 이 함수 안에서 호출하고, effect 정리 함수에서 반환된 `cancel`을 부르도록 했습니다. 이제 스크롤은 커진 뷰포트를 기준으로 계산되고, 혹시 위치가 어긋나도 1번의 안전망이 되돌립니다.

## 배운 점

- **iOS 앱 웹뷰에서 키보드는 "레이아웃 변경"입니다.** 모바일 사파리처럼 화면 위에 덮이는 게 아니라 프레임 크기가 바뀌는 경우가 있습니다. 키보드가 오르내리는 시점에 스크롤이나 위치 계산을 하는 코드는 이 리사이즈를 전제로 짜야 합니다.
- **고정 지연(`setTimeout(…, N)`)은 "끝났다"는 신호가 아닙니다.** 기기 속도나 애니메이션 길이가 달라지면 바로 어긋납니다. 기다려야 할 대상이 있다면 그 대상의 변화(여기서는 `resize`)가 멎는 것을 기다리고, 신호가 오지 않는 경우를 위한 상한을 함께 둡니다.
- **브라우저가 해 줄 거라고 믿은 정리를 직접 해야 할 때가 있습니다.** 컨테이너가 커지면 `scrollTop`이 알아서 줄어들 거라 기대했지만, 그 정리는 다음 스크롤까지 미뤄졌습니다. 이런 경우 원인을 고치는 것과 별개로, 상태를 범위 안으로 되돌리는 작은 안전망을 두는 편이 안심이 됩니다.
