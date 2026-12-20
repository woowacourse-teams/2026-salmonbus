import { QueryClient, notifyManager } from "@tanstack/react-query";

// 기본 스케줄러는 setTimeout(0)이라, 타이머가 멈춘 E2E의 가짜 시계에서는 구독자에게 알림이 가지 않는다.
notifyManager.setScheduler(queueMicrotask);

export const queryClient = new QueryClient();
