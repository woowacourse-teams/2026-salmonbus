import { describe, expect, it } from "@jest/globals";
import { QueryClient, QueryObserver, onlineManager } from "@tanstack/react-query";
import { cancellationReasonFrom } from "./cancellation";
import type { ApiFailure, ApiResult, ApiSuccess } from "./client";
import {
  disposableSignalFrom,
  heldFailuresFrom,
  nextPollSession,
  outdatedSnapshotOf,
  polledQueryOptions,
  pollDecisionFrom,
  refetchPolledQuery,
  reloadPolledQueries,
  updatePolledBody,
  requestStateFrom,
  resourceFrom,
  snapshotFrom,
  type PolledQuery,
  type PolledSnapshot,
} from "./polledQuery";

function success(body: string, maxAgeSeconds: number | null = 15): ApiSuccess<string> {
  return {
    ok: true,
    body,
    status: 200,
    requestId: null,
    clock: null,
    lifetime: { noStore: false, ageSeconds: 0, maxAgeSeconds },
  };
}

const TIMEOUT: ApiFailure = { kind: "timeout" };
const NOT_FOUND: ApiFailure = {
  kind: "contract",
  status: 404,
  retryAfterMs: null,
  error: { code: "FAVORITE_NOT_FOUND", message: "없음", requestId: "test" },
};
const QUERY: PolledQuery<string> = { queryKey: ["test"], request: () => Promise.resolve(success("응답")) };

describe("snapshotFrom", () => {
  it("성공한 응답과 받은 시각을 함께 담는다", () => {
    const result = success("응답");
    expect(snapshotFrom(result, 1_000)).toEqual({ success: result, receivedAt: 1_000 });
  });

  it("실패한 응답은 실패 값을 그대로 던진다", () => {
    let thrown: unknown;
    try {
      snapshotFrom({ ok: false, failure: TIMEOUT }, 1_000);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBe(TIMEOUT);
  });
});

describe("disposableSignalFrom", () => {
  it("사유 없는 취소를 화면 종료 사유로 바꿔 넘긴다", () => {
    const source = new AbortController();
    const signal = disposableSignalFrom(source.signal);
    expect(signal.aborted).toBe(false);

    source.abort();

    expect(cancellationReasonFrom(source.signal.reason)).toBe("unknown");
    expect(signal.aborted).toBe(true);
    expect(cancellationReasonFrom(signal.reason)).toBe("disposed");
  });

  it("이미 취소된 signal을 받으면 취소된 signal을 돌려준다", () => {
    const source = new AbortController();
    source.abort();

    const signal = disposableSignalFrom(source.signal);

    expect(signal.aborted).toBe(true);
    expect(cancellationReasonFrom(signal.reason)).toBe("disposed");
  });
});

describe("pollDecisionFrom", () => {
  it("응답을 받기 전에는 다음 조회를 정하지 않는다", () => {
    expect(pollDecisionFrom(QUERY, { data: undefined, error: null })).toBeNull();
  });

  it("성공한 응답의 max-age만큼 기다렸다가 다시 조회한다", () => {
    const data = snapshotFrom(success("응답", 20), 0);
    expect(pollDecisionFrom(QUERY, { data, error: null })).toEqual({ kind: "again", delayMs: 20_000 });
  });

  it("직전 성공이 남아 있어도 마지막 결과가 실패면 실패 종류로 정한다", () => {
    const data = snapshotFrom(success("응답", 20), 0);
    expect(pollDecisionFrom(QUERY, { data, error: TIMEOUT })).toEqual({ kind: "again", delayMs: 60_000 });
    expect(pollDecisionFrom(QUERY, { data, error: NOT_FOUND })).toEqual({ kind: "stop" });
  });

  it("마지막 결과가 실패면 조회 규칙에 직전 성공을 함께 넘긴다", () => {
    const seen: (string | null)[] = [];
    const query: PolledQuery<string> = {
      ...QUERY,
      nextPoll: (_result, latestSuccess) => {
        seen.push(latestSuccess?.body ?? null);
        return { kind: "stop" };
      },
    };
    pollDecisionFrom(query, { data: undefined, error: TIMEOUT });
    pollDecisionFrom(query, { data: snapshotFrom(success("응답"), 0), error: TIMEOUT });

    expect(seen).toEqual([null, "응답"]);
  });

  it("조회마다 정한 규칙이 있으면 그 규칙을 쓴다", () => {
    const stopping: PolledQuery<string> = { ...QUERY, nextPoll: () => ({ kind: "stop" }) };
    const data = snapshotFrom(success("응답", 20), 0);
    expect(pollDecisionFrom(stopping, { data, error: null })).toEqual({ kind: "stop" });
  });
});

describe("resourceFrom", () => {
  it("응답도 실패도 없으면 pending이다", () => {
    expect(resourceFrom<string>({ data: undefined, error: null })).toEqual({ status: "pending" });
  });

  it("응답 없이 실패하면 loadingError다", () => {
    expect(resourceFrom<string>({ data: undefined, error: TIMEOUT })).toEqual({
      status: "loadingError",
      failure: TIMEOUT,
    });
  });

  it("성공하면 본문, 서버 시계, 받은 시각, 캐시 수명을 담는다", () => {
    const result = success("응답");
    expect(resourceFrom({ data: snapshotFrom(result, 1_000), error: null })).toEqual({
      status: "success",
      latestSuccess: { body: "응답", clock: null, receivedAt: 1_000 },
      lifetime: result.lifetime,
    });
  });

  it("성공한 뒤 실패하면 직전 성공을 남긴 refetchError다", () => {
    expect(resourceFrom({ data: snapshotFrom(success("응답"), 1_000), error: TIMEOUT })).toEqual({
      status: "refetchError",
      failure: TIMEOUT,
      latestSuccess: { body: "응답", clock: null, receivedAt: 1_000 },
    });
  });
});

describe("requestStateFrom", () => {
  const again = { kind: "again", delayMs: 15_000 } as const;

  it("요청 중이면 화면이 숨어 있어도 loading이다", () => {
    expect(requestStateFrom(true, false, again)).toBe("loading");
  });

  it("화면이 숨어 있으면 다음 조회가 정해져 있어도 stopped다", () => {
    expect(requestStateFrom(false, false, again)).toBe("stopped");
  });

  it("보이는 화면에서 다음 조회가 정해져 있으면 scheduled다", () => {
    expect(requestStateFrom(false, true, again)).toBe("scheduled");
  });

  it("다시 조회하지 않기로 했으면 stopped다", () => {
    expect(requestStateFrom(false, true, { kind: "stop" })).toBe("stopped");
  });

  it("보이는 화면에서 첫 요청을 시작하기 전에는 loading이다", () => {
    expect(requestStateFrom(false, true, null)).toBe("loading");
  });
});

const settled = () => new Promise((resolve) => setImmediate(resolve));

describe("heldFailuresFrom", () => {
  const waiting = { data: undefined, error: null };
  const failed = { data: undefined, error: TIMEOUT };
  const succeeded = { data: { success: success("응답"), receivedAt: 1 }, error: null };

  it("재시도 중이라 error가 비어도 조회마다 직전 실패를 유지한다", () => {
    const held = heldFailuresFrom(new Map(), ["A", "B"], [failed, waiting]);

    expect([...held]).toEqual([["A", TIMEOUT]]);
    expect(heldFailuresFrom(held, ["A", "B"], [waiting, waiting])).toBe(held);
  });

  it("성공했거나 더는 조회하지 않는 실패는 버린다", () => {
    const held = heldFailuresFrom(new Map(), ["A", "B"], [failed, failed]);

    expect([...heldFailuresFrom(held, ["A", "C"], [succeeded, waiting])]).toEqual([]);
  });
});

describe("outdatedSnapshotOf", () => {
  const query: PolledQuery<string> = { ...QUERY, expiresAtNextPoll: true };
  const received = () => ({ data: { success: success("응답", 15), receivedAt: 1_000 }, error: null });

  it("다음 조회 시각이 지난 응답만 돌려준다", () => {
    const state = received();
    expect(outdatedSnapshotOf(query, state, 15_999)).toBeNull();
    expect(outdatedSnapshotOf(query, state, 16_000)).toBe(state.data);
  });

  it("마지막 조회가 실패했으면 직전 성공을 지난 응답으로 본다", () => {
    const state = { ...received(), error: TIMEOUT };
    expect(outdatedSnapshotOf(query, state, 1_000)).toBe(state.data);
  });

  it("켜지 않은 조회와 다시 조회하지 않는 응답은 시간이 지나도 보여 준다", () => {
    expect(outdatedSnapshotOf(QUERY, received(), 60_000)).toBeNull();
    expect(outdatedSnapshotOf({ ...query, nextPoll: () => ({ kind: "stop" }) }, received(), 60_000)).toBeNull();
  });
});

describe("nextPollSession", () => {
  const none = () => null;
  const start = (errors: number) => nextPollSession(null, "A", true, errors, none);
  const hideAndReturn = (errorsAtHide: number, errorsAtReturn: number) => {
    const hidden = nextPollSession(start(0), "A", false, errorsAtHide, none);
    return nextPollSession(hidden, "A", true, errorsAtReturn, none);
  };

  it("숨은 동안 난 실패는 이 구독의 실패로 세지 않는다", () => {
    expect(hideAndReturn(0, 1).errorsBefore).toBe(1);
  });

  it("보이는 동안 난 실패는 숨었다 돌아와도 이 구독의 실패로 남는다", () => {
    expect(hideAndReturn(1, 1).errorsBefore).toBe(0);
  });

  it("조회가 바뀔 때만 새로 시작한다", () => {
    const session = start(0);
    expect(nextPollSession(session, "A", true, 2, none)).toBe(session);
    expect(nextPollSession(session, "B", true, 2, none)).toMatchObject({ key: "B", errorsBefore: 2 });
  });
});

describe("polledQueryOptions", () => {
  function observed(query: PolledQuery<string>, active: boolean) {
    const client = new QueryClient();
    const observer = new QueryObserver(client, polledQueryOptions(query, active));
    const unsubscribe = observer.subscribe(() => undefined);
    return {
      client,
      observer,
      close: () => {
        unsubscribe();
        client.clear();
      },
    };
  }

  it("화면이 숨어 있으면 요청하지 않는다", async () => {
    let requests = 0;
    const query: PolledQuery<string> = { ...QUERY, request: () => (requests++, Promise.resolve(success("응답"))) };
    const { close } = observed(query, false);
    await settled();
    close();

    expect(requests).toBe(0);
  });

  it("보이는 화면에서는 요청하고 응답을 캐시에 담는다", async () => {
    let requests = 0;
    const query: PolledQuery<string> = { ...QUERY, request: () => (requests++, Promise.resolve(success("응답"))) };
    const { observer, close } = observed(query, true);
    await settled();
    const { data } = observer.getCurrentResult();
    close();

    expect(requests).toBe(1);
    expect(data?.success.body).toBe("응답");
  });

  it("final이 켜진 stop 뒤로는 화면이 보여도 다시 조회하지 않는다", async () => {
    const failing: PolledQuery<string> = {
      ...QUERY,
      request: () => Promise.resolve({ ok: false, failure: NOT_FOUND }),
    };
    const enabledAfterStop = async (query: PolledQuery<string>) => {
      const { client, observer, close } = observed(query, true);
      await settled();
      const enabled = observer.options.enabled;
      const cached = client.getQueryCache().find<PolledSnapshot<string>, ApiFailure>({ queryKey: query.queryKey });
      const result = typeof enabled === "function" && cached !== undefined ? enabled(cached) : enabled;
      close();
      return result;
    };

    expect(await enabledAfterStop(failing)).toBe(true);
    expect(await enabledAfterStop({ ...failing, nextPoll: () => ({ kind: "stop", final: true }) })).toBe(false);
  });

  it("최종 멈춤 실패가 캐시에 남아 있어도 새로 시작한 구독은 한 번 다시 조회한다", async () => {
    let requests = 0;
    const query: PolledQuery<string> = {
      ...QUERY,
      request: () => (requests++, Promise.resolve({ ok: false, failure: NOT_FOUND })),
      nextPoll: () => ({ kind: "stop", final: true }),
    };
    const client = new QueryClient();
    const subscribed = () => {
      const errorsBefore = client.getQueryState(query.queryKey)?.errorUpdateCount ?? 0;
      const observer = new QueryObserver(client, polledQueryOptions(query, true, errorsBefore));
      const leave = observer.subscribe(() => undefined);
      const enabledNow = () => {
        const enabled = observer.options.enabled;
        const cached = client.getQueryCache().find<PolledSnapshot<string>, ApiFailure>({ queryKey: query.queryKey });
        return typeof enabled === "function" && cached !== undefined ? enabled(cached) : enabled;
      };
      return { leave, enabledNow };
    };

    const first = subscribed();
    await settled();
    const enabledAfterFirstFailure = first.enabledNow();
    first.leave();
    const second = subscribed();
    await settled();
    const enabledAfterSecondFailure = second.enabledNow();
    second.leave();
    client.clear();

    expect(requests).toBe(2);
    expect(enabledAfterFirstFailure).toBe(false);
    expect(enabledAfterSecondFailure).toBe(false);
  });

  it("직전 성공을 버리는 실패 뒤에는 다른 실패가 이어져도 이전 응답을 돌려주지 않는다", async () => {
    const client = new QueryClient();
    const results: ApiResult<string>[] = [
      success("이전 응답"),
      { ok: false, failure: NOT_FOUND },
      { ok: false, failure: TIMEOUT },
    ];
    const query: PolledQuery<string> = {
      ...QUERY,
      request: () => Promise.resolve(results.shift() ?? success("새 응답")),
      discardsSuccess: (failure) => failure === NOT_FOUND,
    };
    const seen: string[] = [];
    for (let count = 0; count < 4; count += 1) {
      refetchPolledQuery(client, query);
      await settled();
      const state = client.getQueryState<PolledSnapshot<string>, ApiFailure>(query.queryKey);
      if (state !== undefined) seen.push(resourceFrom(state).status);
    }
    client.clear();

    expect(seen).toEqual(["success", "loadingError", "loadingError", "success"]);
  });

  it("직전 성공을 버리는 조회라도 요청이 취소되면 버리지 않는다", async () => {
    const client = new QueryClient();
    refetchPolledQuery(client, QUERY);
    await settled();
    refetchPolledQuery(client, {
      ...QUERY,
      request: (signal) =>
        new Promise((resolve) => {
          signal.addEventListener("abort", () => resolve({ ok: false, failure: { kind: "aborted" } }));
        }),
      discardsSuccess: () => true,
    });
    await settled();
    await client.cancelQueries({ queryKey: QUERY.queryKey });
    await settled();
    const body = client.getQueryData<PolledSnapshot<string>>(QUERY.queryKey)?.success.body;
    client.clear();

    expect(body).toBe("응답");
  });

  it("최종 멈춤이 성공이면 새로 시작한 구독도 다시 조회하지 않는다", async () => {
    let requests = 0;
    const query: PolledQuery<string> = {
      ...QUERY,
      request: () => (requests++, Promise.resolve(success("응답"))),
      nextPoll: () => ({ kind: "stop", final: true }),
    };
    const client = new QueryClient();
    const first = new QueryObserver(client, polledQueryOptions(query, true));
    const leave = first.subscribe(() => undefined);
    await settled();
    leave();
    const second = new QueryObserver(client, polledQueryOptions(query, true));
    const leaveAgain = second.subscribe(() => undefined);
    await settled();
    leaveAgain();
    client.clear();

    expect(requests).toBe(1);
  });

  it("다음 조회까지의 간격은 캐시 상태가 바뀔 때만 다시 계산한다", () => {
    let calls = 0;
    const query: PolledQuery<string> = {
      ...QUERY,
      nextPoll: () => ({ kind: "again", delayMs: 10_000 + 1_000 * calls++ }),
    };
    const interval = polledQueryOptions(query, true).refetchInterval as (cached: { state: object }) => number | false;
    const first = { data: snapshotFrom(success("응답"), 0), error: null };
    const second = { data: snapshotFrom(success("다음 응답"), 1), error: null };

    expect(interval({ state: first })).toBe(10_000);
    expect(interval({ state: first })).toBe(10_000);
    expect(interval({ state: second })).toBe(11_000);
  });

  it("연결이 끊겼다가 돌아오면 보이는 화면의 조회를 다시 요청한다", async () => {
    let requests = 0;
    const query: PolledQuery<string> = { ...QUERY, request: () => (requests++, Promise.resolve(success("응답"))) };
    const { client, close } = observed(query, true);
    // 실제 앱에서는 QueryClientProvider가 마운트될 때 QueryClient가 네트워크 연결 상태를 구독한다.
    client.mount();
    await settled();
    onlineManager.setOnline(false);
    onlineManager.setOnline(true);
    await settled();
    client.unmount();
    close();

    expect(requests).toBe(2);
  });

  it("TanStack Query가 요청을 취소하면 요청 함수는 화면 종료 사유를 받는다", async () => {
    const client = new QueryClient();
    let received: AbortSignal | undefined;
    refetchPolledQuery(client, {
      ...QUERY,
      request: (signal) => {
        received = signal;
        return new Promise(() => undefined);
      },
    });
    await settled();
    await client.cancelQueries({ queryKey: QUERY.queryKey });
    client.clear();

    expect(received?.aborted).toBe(true);
    expect(cancellationReasonFrom(received?.reason)).toBe("disposed");
  });
});

describe("updatePolledBody", () => {
  it("캐시에 있는 응답 본문만 바꾸고 받은 시각은 그대로 둔다", async () => {
    const client = new QueryClient();
    refetchPolledQuery(client, QUERY);
    await settled();
    const before = client.getQueryData<PolledSnapshot<string>>(QUERY.queryKey);

    updatePolledBody(client, QUERY, (body) => `${body} 수정`);

    const after = client.getQueryData<PolledSnapshot<string>>(QUERY.queryKey);
    client.clear();
    expect(after?.success.body).toBe("응답 수정");
    expect(after?.receivedAt).toBe(before?.receivedAt);
  });

  it("진행 중이던 조회의 늦은 응답이 바꾼 본문을 덮어쓰지 않는다", async () => {
    const client = new QueryClient();
    refetchPolledQuery(client, QUERY);
    await settled();
    let respond!: (result: ApiSuccess<string>) => void;
    refetchPolledQuery(client, {
      ...QUERY,
      request: () => new Promise<ApiSuccess<string>>((resolve) => (respond = resolve)),
    });
    await settled();

    updatePolledBody(client, QUERY, () => "저장한 값");
    respond(success("쓰기 전 응답"));
    await settled();

    const after = client.getQueryData<PolledSnapshot<string>>(QUERY.queryKey);
    client.clear();
    expect(after?.success.body).toBe("저장한 값");
  });

  it("아직 받은 응답이 없으면 아무것도 하지 않는다", () => {
    const client = new QueryClient();
    updatePolledBody(client, QUERY, () => "값");
    expect(client.getQueryData(QUERY.queryKey)).toBeUndefined();
  });
});

describe("updatePolledBody의 다시 조회", () => {
  async function requestsAfterUpdate(whileFetching: boolean) {
    const client = new QueryClient();
    let requests = 0;
    const query: PolledQuery<string> = {
      ...QUERY,
      nextPoll: () => ({ kind: "stop" }),
      request: () => {
        requests += 1;
        return whileFetching && requests === 2 ? new Promise(() => undefined) : Promise.resolve(success("응답"));
      },
    };
    const leave = new QueryObserver(client, polledQueryOptions(query, true)).subscribe(() => undefined);
    await settled();
    if (whileFetching) refetchPolledQuery(client, query);
    await settled();
    const before = requests;
    updatePolledBody(client, query, (body) => body);
    await settled();
    leave();
    client.clear();
    return requests - before;
  }

  it("진행 중이던 조회를 취소했으면 한 번 다시 조회한다", async () => {
    expect(await requestsAfterUpdate(true)).toBe(1);
  });

  it("진행 중이던 조회가 없으면 다시 조회하지 않는다", async () => {
    expect(await requestsAfterUpdate(false)).toBe(0);
  });
});

describe("refetchPolledQuery", () => {
  it("같은 키의 요청이 진행 중이어도 그 요청을 버리고 넘긴 요청 함수로 조회한다", async () => {
    const client = new QueryClient();
    const called: string[] = [];
    let respond!: (result: ApiSuccess<string>) => void;
    const ordinary: PolledQuery<string> = {
      ...QUERY,
      request: () => {
        called.push("ordinary");
        return new Promise<ApiSuccess<string>>((resolve) => {
          respond = resolve;
        });
      },
    };
    const revalidating: PolledQuery<string> = {
      ...QUERY,
      request: () => (called.push("revalidating"), Promise.resolve(success("다시 확인한 응답"))),
    };
    const observer = new QueryObserver(client, polledQueryOptions(ordinary, true));
    const leave = observer.subscribe(() => undefined);
    await settled();

    refetchPolledQuery(client, revalidating);
    await settled();
    respond(success("늦게 온 응답"));
    await settled();
    const body = client.getQueryData<PolledSnapshot<string>>(QUERY.queryKey)?.success.body;
    leave();
    client.clear();

    expect(called).toEqual(["ordinary", "revalidating"]);
    expect(body).toBe("다시 확인한 응답");
  });
});

describe("reloadPolledQueries", () => {
  it("첫 조회가 진행 중이어도 그 요청을 버리고 다시 조회한다", async () => {
    const client = new QueryClient();
    const responses: Array<(result: ApiSuccess<string>) => void> = [];
    const query: PolledQuery<string> = {
      queryKey: ["favorites", "home"],
      request: () =>
        new Promise<ApiSuccess<string>>((resolve) => {
          responses.push(resolve);
        }),
    };
    const observer = new QueryObserver(client, polledQueryOptions(query, true));
    const leave = observer.subscribe(() => undefined);
    await settled();

    reloadPolledQueries(client, ["favorites"]);
    await settled();
    responses[0]?.(success("쓰기 전 응답"));
    responses[1]?.(success("쓰기 뒤 응답"));
    await settled();
    const body = client.getQueryData<PolledSnapshot<string>>(query.queryKey)?.success.body;
    leave();
    client.clear();

    expect(responses).toHaveLength(2);
    expect(body).toBe("쓰기 뒤 응답");
  });

  it("보고 있는 화면이 없는 조회는 캐시에서 지우고, 보고 있는 조회는 응답이 올 때까지 남긴다", async () => {
    const client = new QueryClient();
    const shown: PolledQuery<string> = { ...QUERY, queryKey: ["favorites", "groups"] };
    const left: PolledQuery<string> = { ...QUERY, queryKey: ["favorites", "home"] };
    refetchPolledQuery(client, left);
    const leave = new QueryObserver(client, polledQueryOptions(shown, true)).subscribe(() => undefined);
    await settled();

    reloadPolledQueries(client, ["favorites"]);
    await settled();
    const bodies = [shown, left].map(
      ({ queryKey }) => client.getQueryData<PolledSnapshot<string>>(queryKey)?.success.body,
    );
    leave();
    client.clear();

    expect(bodies).toEqual(["응답", undefined]);
  });
});
