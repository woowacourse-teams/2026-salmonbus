import { useState, useSyncExternalStore } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Meta, StoryObj } from "@storybook/react-webpack5";
import { useActionGuidance } from "@/pages/verdict-board/hooks/useActionGuidance";

function Guidance() {
  const view = useActionGuidance({
    routeId: "3330",
    stationId: "10011",
    stopSequence: 11,
    direction: "UP",
    referenceVersionId: "1",
  });
  return <p>{view.status === "shown" ? view.line : "안내 없음"}</p>;
}

function SharedGuidance() {
  const [client] = useState(() => new QueryClient());
  const [first, setFirst] = useState(true);
  const [second, setSecond] = useState(false);
  const cache = client.getQueryCache();
  // 문구가 사라져도 한쪽이 계속 조회할 수 있어 실제로 남은 구독자를 표시한다.
  const count = useSyncExternalStore(
    (notify) => cache.subscribe(notify),
    () => cache.findAll({ type: "active" }).reduce((sum, query) => sum + query.getObserversCount(), 0),
  );
  return (
    <QueryClientProvider client={client}>
      <button onClick={() => setSecond(true)}>두 번째 구독 시작</button>
      <button onClick={() => setFirst(false)}>첫 번째 구독 해제</button>
      {first && <Guidance />}
      {second && <Guidance />}
      <output aria-label="조회 중인 구독자 수">{count}</output>
    </QueryClientProvider>
  );
}

const meta = {
  title: "Tests/ActionGuidance",
  component: SharedGuidance,
  tags: ["skip-visual", "!dev"],
} satisfies Meta<typeof SharedGuidance>;

export default meta;
export const Shared: StoryObj<typeof meta> = {};
