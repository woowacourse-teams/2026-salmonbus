import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { QueryObserver, notifyManager } from "@tanstack/react-query";
import { queryClient } from "./queryClient";

afterEach(() => {
  queryClient.clear();
  jest.useRealTimers();
});

describe("queryClient", () => {
  it("타이머가 멈춰 있어도 조회 결과를 구독자에게 알린다", async () => {
    jest.useFakeTimers({ doNotFake: ["queueMicrotask", "nextTick", "setImmediate"] });
    const observer = new QueryObserver(queryClient, {
      queryKey: ["알림 스케줄러"],
      queryFn: () => "응답",
      retry: false,
    });
    const received: unknown[] = [];
    // useQuery가 구독하는 방식과 같다. batchCalls로 감싼 구독자는 스케줄러를 거쳐 불린다.
    const unsubscribe = observer.subscribe(
      notifyManager.batchCalls(() => received.push(observer.getCurrentResult().data)),
    );

    await new Promise((resolve) => setImmediate(resolve));
    unsubscribe();

    expect(received).toContain("응답");
  });
});
