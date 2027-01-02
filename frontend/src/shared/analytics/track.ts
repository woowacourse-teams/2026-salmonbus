import {
  isAnalyticsEnabled,
  createSendTicket,
  sendThroughAnalyticsSdk,
  setAnalyticsMemberId,
  whenAnalyticsSdkReady,
} from "./analytics";
import type { EventMap } from "./events";

const LEAVING_WAIT_LIMIT_MS = 300;

export function track<E extends keyof EventMap>(event: E, properties: EventMap[E]) {
  if (!isAnalyticsEnabled()) return;
  sendThroughAnalyticsSdk((amplitude, eventOptions) => amplitude.track(event, properties, eventOptions));
}

// 회원 ID를 먼저 맞춘 뒤 보내서, 앱 조립 순서와 상관없이 이 이벤트에 회원 ID가 붙는다.
export function trackAsMember<E extends keyof EventMap>(memberId: string, event: E, properties: EventMap[E]) {
  setAnalyticsMemberId(memberId);
  track(event, properties);
}

// SDK가 다음 틱에 이벤트를 큐에 추가하기 전에 페이지를 떠나면 이벤트가 유실될 수 있다.
// 페이지 이동을 지연시키지 않도록 beacon으로 전환하고 즉시 flush를 호출한다.
export async function trackBeforeLeaving<E extends keyof EventMap>(event: E, properties: EventMap[E]) {
  if (!isAnalyticsEnabled()) return;
  const ticket = createSendTicket();
  const timeout = new Promise<null>((resolve) => window.setTimeout(resolve, LEAVING_WAIT_LIMIT_MS, null));
  const amplitude = await Promise.race([whenAnalyticsSdkReady(), timeout]);
  if (!amplitude || !ticket.isAllowed()) return;

  const restoreTransport = () => amplitude.setTransport("fetch");
  let sent: Promise<unknown>;
  try {
    amplitude.setTransport("beacon");
    sent = amplitude.track(event, properties, ticket.eventOptions).promise;
    amplitude.flush();
  } catch {
    /* 이벤트를 보내지 못해도 화면 이동은 막지 않는다. */
    restoreTransport();
    return;
  }
  // 대기 시간이 지나도 전송이 끝난 뒤에만 fetch로 복원한다. 먼저 복원하면 이전 flush가 끝난 뒤 이 이벤트가 fetch로 전송돼 페이지 이동 중에 끊길 수 있다.
  const sendFinished = sent.then(restoreTransport, restoreTransport);
  await Promise.race([sendFinished, timeout]);
}
