import { QueryClient, notifyManager } from "@tanstack/react-query";

// 기본 스케줄러는 setTimeout(0)이라, 타이머가 멈춘 E2E의 가짜 시계에서는 구독자에게 알림이 가지 않는다.
notifyManager.setScheduler(queueMicrotask);

export const queryClient = new QueryClient();

// TanStack Query는 연결 상태가 offline에서 online으로 바뀔 때만 다시 조회한다.
// 지금 화면은 online 이벤트가 올 때마다 다시 조회하므로 그 동작을 유지한다.
if (typeof window !== "undefined") {
  window.addEventListener("online", () => {
    void queryClient.refetchQueries({ type: "active" }, { cancelRefetch: false });
  });
}
