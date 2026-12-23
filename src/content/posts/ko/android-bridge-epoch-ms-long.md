---
title: "epoch ms가 0이 되던 Android 위젯: 웹 브리지에서 숫자를 읽을 때 생긴 일"
description: "Capacitor 앱의 Android 홈 위젯이 앱을 열 때마다 '기록 중이 아니에요'로 바뀌던 문제. 원인은 JSON 정수가 Integer 범위를 넘으면 Long이 된다는 사실이었습니다."
date: 2026-12-23
lang: ko
translationKey: android-bridge-epoch-ms-long
tags: ["StayLog", "Capacitor", "Android", "위젯"]
---

StayLog는 웹(Next.js) 화면을 Capacitor로 감싸고, 위치·위젯처럼 OS에 붙는 부분은 네이티브 플러그인으로 만든 앱입니다. 홈 화면 위젯은 지금 어디에 몇 분째 머무는 중인지를 보여 줍니다.

## 문제

Android 홈 위젯이 기록 중인데도 "기록 중이 아니에요"로 보였습니다. 앱 홈은 분명히 "머무는 중"인데 위젯만 쉬는 상태였습니다.

처음 찾은 원인은 따로 있었습니다. 장소 A의 퇴장 유예가 도는 사이 장소 B에 도착하면, A의 유예가 끝날 때 네이티브 코드가 장소를 보지 않고 위젯을 끄는 버그였습니다. 고쳐서 테스트 환경에 올렸는데, A→B 이동이 없는 상황에서도 증상이 그대로였습니다.

## 원인

웹은 앱을 열 때마다 서버에서 받은 방문 상태를 네이티브로 넘겨 위젯을 갱신합니다.

```ts
pushWidgetState({
  trackingActive: true,
  placeName: "헬스장",
  startedAtMs: session.startedAt, // 예: 1797466889617
});
```

Android 플러그인은 이렇게 읽고 있었습니다.

```java
Double startedAt = call.getDouble("startedAtMs");
long startedAtMs = startedAt != null ? startedAt.longValue() : 0L;
```

여기서 `getDouble`이 항상 `null`이었습니다. 웹에서 넘긴 인자는 JSON을 거쳐 org.json이 파싱하는데, org.json은 정수가 `Integer` 범위(약 21억) 안이면 `Integer`, 넘으면 `Long`으로 만듭니다. Capacitor의 `getDouble`은 `Double`·`Float`·`Integer`만 숫자로 돌려주고 `Long`이면 `null`을 줍니다.

epoch 밀리초는 1970년 1월 말에 이미 `Integer` 최댓값을 넘었습니다. 그래서 시작 시각은 늘 `0`이었고, 시작 시각이 있어야 "머무는 중"을 그리는 위젯은 앱을 열 때마다 쉬는 상태로 덮였습니다. 퇴장 시각, 유예 종료 시각도 같은 이유로 버려졌습니다. 반면 같은 함수에서 읽던 체류 기준 10분(600000ms)은 `Integer` 범위라 멀쩡했습니다. 같은 getter인데 값에 따라 되고 안 되니, 코드만 봐서는 보이지 않았습니다.

## 왜 5개월 가까이 몰랐나

Android 위젯을 넣은 7월 말부터 이 상태였습니다. 장소에 도착하면 네이티브 코드가 시작 시각을 `long`으로 직접 써서 위젯이 정상이었고, 틀어지는 건 그 뒤 앱을 열어 웹이 상태를 다시 넘길 때뿐이었습니다. 실기기에서는 "도착 직후"만 확인했고, 웹에서 넘긴 값이 Android에서 어떤 타입이 되는지 보는 테스트나 로그는 없었습니다.

## 해결

브리지 값을 타입과 관계없이 `long`으로 읽는 함수를 만들었습니다.

```java
public final class JsNumber {
  public static Long asLong(Object v) {
    return v instanceof Number ? ((Number) v).longValue() : null;
  }
}

Long startedAt = JsNumber.asLong(call.getData().opt("startedAtMs"));
```

`Number`이기만 하면 받고, 문자열이나 빈 값은 `null`입니다. 테스트에는 막아야 할 사례(`Long`으로 온 epoch ms)와 지켜야 할 사례(작은 정수, 소수)를 함께 넣었고, 테스트 환경에서 앱을 연 뒤에도 위젯에 장소와 시간이 남는 것을 확인했습니다.

## 배운 점

- **브리지를 건너는 숫자는 타입이 바뀝니다.** JavaScript의 숫자는 하나지만, JSON을 거쳐 Java로 가면 크기에 따라 `Integer`·`Long`·`Double`로 갈립니다. 시각, ID처럼 큰 정수는 특히 조심합니다.
- **`null`을 곧바로 기본값 `0`으로 바꾸면 실패가 숨습니다.** "값이 없다"와 "읽지 못했다"를 구분하고, 읽지 못한 값은 로그로 남기는 편이 낫습니다.
- **한 화면에 쓰는 경로가 여럿이면 경로마다 확인합니다.** 위젯은 네이티브와 웹이 둘 다 썼는데 확인은 네이티브 쪽만 했습니다.
- **고쳤는데 그대로라면 원인이 하나가 아닐 수 있습니다.** 첫 번째 버그도 진짜였지만, 고친 뒤 실기기에서 다시 본 덕분에 두 번째 원인을 찾았습니다.
