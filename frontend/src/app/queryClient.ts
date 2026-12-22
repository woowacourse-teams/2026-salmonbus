import { QueryClient, notifyManager, onlineManager } from "@tanstack/react-query";

// 기본 스케줄러는 setTimeout(0)이라, 타이머가 멈춘 E2E의 가짜 시계에서는 구독자에게 알림이 가지 않는다.
notifyManager.setScheduler(queueMicrotask);

// 라이브러리는 시작할 때 연결된 것으로 보고 바뀔 때만 알린다. 끊긴 채로 시작하면 연결이 돌아온 것을 알지 못한다.
if (navigator.onLine === false) onlineManager.setOnline(false);

export const queryClient = new QueryClient();
