import { appHostFrom } from "@/shared/bridge/bridge";
import { clientPropertiesFrom } from "@/shared/bridge/clientProperties";
import { clientPropertiesPluginFor } from "./clientPropertiesPlugin";
import { isAnalyticsOptOutChange, loadAnalyticsOptOut, storeAnalyticsOptOut } from "./optOutStorage";

interface Engagement {
  disable(): void;
  enable(): void;
}

type AmplitudeSdk = typeof import("@amplitude/unified");
type EventOptions = NonNullable<Parameters<AmplitudeSdk["track"]>[2]>;

let initialized = false;
let sdkLoading: Promise<AmplitudeSdk | null> | null = null;
let sdkFailed = false;
let optedOut = false;
let optOutCount = 0;
// undefined는 로그인 여부를 확인하기 전이고, null은 비회원으로 확인된 상태다.
let memberId: string | null | undefined;
let resumeStart: (() => void) | null = null;
const optOutListeners = new Set<() => void>();

export function initAnalytics() {
  if (typeof window === "undefined") {
    return;
  }

  optedOut = loadAnalyticsOptOut();
  window.addEventListener("storage", (event) => {
    if (isAnalyticsOptOutChange(event)) followOptOut(loadAnalyticsOptOut());
  });
  if (!optedOut) startAnalytics();
}

function afterWindowLoad(): Promise<void> {
  if (document.readyState === "complete") return Promise.resolve();
  return new Promise((resolve) => window.addEventListener("load", () => resolve(), { once: true }));
}

// SDK를 불러온 뒤에도 초기화가 실패할 수 있다. 실패 이후 호출에는 null을 반환하도록 매번 상태를 확인한다.
export function whenAnalyticsSdkReady(): Promise<AmplitudeSdk | null> | null {
  return sdkLoading?.then((amplitude) => (sdkFailed ? null : amplitude)) ?? null;
}

// SDK가 준비되면 callAnalyticsSdk에 전달한 콜백을 등록 순서대로 실행한다.
export function callAnalyticsSdk(action: (amplitude: AmplitudeSdk) => void) {
  void whenAnalyticsSdkReady()?.then((amplitude) => {
    if (amplitude) action(amplitude);
  });
}

// 이벤트 처리 전에 로그인 상태가 바뀌어도 다른 회원의 기록으로 남지 않도록 호출 시점의 회원 ID를 저장한다.
// 호출 후 한 번이라도 수집을 거부했다면 다시 동의해도 해당 이벤트는 전송하지 않는다.
export function createSendTicket() {
  const optOutCountOnCall = optOutCount;
  const memberIdOnCall = memberId;
  return {
    isAllowed: () => isAnalyticsEnabled() && optOutCount === optOutCountOnCall,
    // 로그인 여부를 확인하기 전에는 SDK의 회원 ID를 유지한다.
    // 비회원의 이벤트에서 기존 ID를 지우려면 SDK 타입이 허용하지 않는 user_id: undefined를 명시해야 한다.
    eventOptions: (memberIdOnCall === undefined ? {} : { user_id: memberIdOnCall ?? undefined }) as EventOptions,
  };
}

export function sendThroughAnalyticsSdk(send: (amplitude: AmplitudeSdk, eventOptions: EventOptions) => void) {
  const ticket = createSendTicket();
  callAnalyticsSdk((amplitude) => {
    if (ticket.isAllowed()) send(amplitude, ticket.eventOptions);
  });
}

function markSdkFailed() {
  sdkFailed = true;
  console.warn("Amplitude SDK를 불러오거나 시작하지 못해 이벤트를 보내지 않습니다");
}

// SDK 로드나 초기화 호출이 실패하면 null을 반환한다. 초기화 도중 발생한 비동기 오류는 markSdkFailed가 처리한다.
async function loadAndStartAmplitude(appVersion: string | undefined): Promise<AmplitudeSdk | null> {
  await afterWindowLoad();
  try {
    const amplitude = await import(/* webpackChunkName: "amplitude" */ "@amplitude/unified");
    // 수집을 거부한 상태에서 SDK를 초기화하면 나중에 동의해도 Session Replay와 Guides & Surveys가 활성화되지 않는다.
    while (optedOut) await new Promise<void>((resolve) => (resumeStart = resolve));
    amplitude.add(clientPropertiesPluginFor(clientPropertiesFrom(appHostFrom())));
    // initAll은 Session Replay 등 플러그인 초기화까지 기다린다. 이벤트 전송이 늦어지지 않도록 완료를 기다리지 않고 실패만 처리한다.
    void amplitude
      .initAll(__AMPLITUDE_API_KEY__, {
        analytics: {
          autocapture: true,
          // 예전에 끈 기록이 SDK 쿠키에 남아 있어도 이 값으로 덮는다.
          optOut: optedOut,
          // IP를 보내지 않으면 Amplitude가 IP로 지역도 추정하지 않는다.
          trackingOptions: { ipAddress: false },
          ...(appVersion ? { appVersion } : {}),
        },
        sessionReplay: { sampleRate: 1 },
        // initAll이 다른 SDK를 초기화한 뒤 이 값을 읽으므로 초기화 도중 수집을 거부해도 Guides & Surveys에 반영된다.
        engagement: {
          get skip() {
            return optedOut;
          },
        },
      })
      .catch(markSdkFailed);
    if (typeof memberId === "string") amplitude.setUserId(memberId);
    return amplitude;
  } catch {
    markSdkFailed();
    return null;
  }
}

function startAnalytics() {
  if (initialized) return;
  if (!__AMPLITUDE_API_KEY__) {
    console.warn("WEBPACK_AMPLITUDE_API_KEY가 비어 있어 Amplitude 이벤트를 보내지 않습니다");
    return;
  }

  initialized = true;

  const appVersion = document.querySelector<HTMLMetaElement>('meta[name="app-version"]')?.content;
  sdkLoading = loadAndStartAmplitude(appVersion);
}

export function isAnalyticsEnabled() {
  return initialized && !sdkFailed && !optedOut;
}

export function isAnalyticsOptedOut() {
  return optedOut;
}

export function subscribeAnalyticsOptOut(listener: () => void) {
  optOutListeners.add(listener);
  return () => {
    optOutListeners.delete(listener);
  };
}

export function setAnalyticsMemberId(nextMemberId: string | null) {
  memberId = nextMemberId;
  // 로그아웃할 때 reset()을 호출하면 device_id가 바뀌어 같은 기기를 다른 사용자로 집계한다.
  callAnalyticsSdk((amplitude) => amplitude.setUserId(nextMemberId ?? undefined));
}

export function setAnalyticsOptOut(nextOptedOut: boolean) {
  storeAnalyticsOptOut(nextOptedOut);
  followOptOut(nextOptedOut);
}

function followOptOut(nextOptedOut: boolean) {
  if (nextOptedOut && !optedOut) optOutCount += 1;
  optedOut = nextOptedOut;
  if (sdkLoading) {
    // 초기화에 실패해도 autocapture와 Session Replay가 동작할 수 있어 SDK에 수집 거부 설정을 전달한다.
    void sdkLoading.then((amplitude) => {
      if (!amplitude) return;
      amplitude.setOptOut(optedOut);
      // Guides & Surveys에는 setOptOut이 적용되지 않아 수집 동의 여부에 따라 별도로 시작하거나 중지한다.
      const engagement = (window as Window & { engagement?: Engagement }).engagement;
      if (optedOut) engagement?.disable();
      else engagement?.enable();
    });
  } else if (!optedOut) {
    startAnalytics();
  }
  if (!optedOut) resumeStart?.();
  optOutListeners.forEach((listener) => listener());
}
