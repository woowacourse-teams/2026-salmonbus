import { QueryClient, notifyManager, onlineManager } from "@tanstack/react-query";

// TanStack Query의 기본 스케줄러는 setTimeout(0)을 호출한다. E2E에서 테스트 시계를 멈춰도 구독자가 알림을 받도록 마이크로태스크로 예약한다.
notifyManager.setScheduler(queueMicrotask);

// TanStack Query는 처음에 온라인으로 가정하고 연결 상태가 바뀔 때만 알린다.
// 오프라인에서 시작한 경우 초기 상태를 바로잡아야 재연결을 감지할 수 있다.
if (navigator.onLine === false) onlineManager.setOnline(false);

export const queryClient = new QueryClient();
