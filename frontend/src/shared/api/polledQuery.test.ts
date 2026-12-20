import { describe, expect, it } from "@jest/globals";
import { cancellationReasonFrom } from "./cancellation";
import type { ApiFailure, ApiSuccess } from "./client";
import {
  disposableSignalFrom,
  pollDecisionFrom,
  requestStateFrom,
  resourceFrom,
  snapshotFrom,
  type PolledQuery,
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
