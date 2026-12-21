import type { ApiResult } from "./client";
import { nextPollFrom, type PollDecision } from "./pollSchedule";
import type { PolledQuery } from "./polledQuery";
import type { PolledResource } from "./polledResource";
import { fetchStationArrivals } from "./stationArrivals.api";
import type { StationArrivalQuery, StationArrivalsResponse } from "./stationArrivals.types";

const MIN_REFRESH_DELAY_MS = 1_000;
const FALLBACK_REFRESH_DELAY_MS = 60_000;
type StationRefreshTiming = Pick<StationArrivalsResponse, "generatedAt"> & {
  refresh: Pick<StationArrivalsResponse["refresh"], "suggestedRefreshAt"> & { reason: string | null };
};

export function stationArrivalSelectionKey(selection: StationArrivalQuery): string {
  if (!("routeId" in selection)) return JSON.stringify([selection.stationId]);
  return JSON.stringify([
    selection.stationId,
    selection.routeId,
    selection.referenceVersionId,
    selection.stopSequence,
    selection.direction,
  ]);
}

/** 수집 중 no-store 응답은 초 단위 Date 대신 응답 생성 시각부터 단조 시계로 진행한다. */
export function withStationArrivalClock<T extends StationRefreshTiming>(
  result: ApiResult<T>,
  elapsedNow: () => number = () => performance.now(),
): ApiResult<T> {
  if (!result.ok) return result;
  const shouldUseGeneratedAt = result.lifetime.noStore && result.body.refresh.reason === "COLLECTING";
  if (result.clock !== null && !shouldUseGeneratedAt) return result;

  const generatedAt = Date.parse(result.body.generatedAt);
  if (!Number.isFinite(generatedAt)) return result;

  const servedAt = generatedAt + result.lifetime.ageSeconds * 1_000;
  const receivedAt = elapsedNow();
  return { ...result, clock: { servedAt, now: () => servedAt + elapsedNow() - receivedAt } };
}

/** HTTP 캐시 최대 5초와 무관하게 서버가 알려준 다음 수집 시각을 따른다. */
export function nextStationArrivalPollFrom(result: ApiResult<StationRefreshTiming>): PollDecision {
  if (!result.ok) return nextPollFrom(result);

  const suggestedAt = Date.parse(result.body.refresh.suggestedRefreshAt);
  const referenceNow = result.clock?.now() ?? Date.parse(result.body.generatedAt) + result.lifetime.ageSeconds * 1_000;
  if (!Number.isFinite(suggestedAt) || !Number.isFinite(referenceNow)) {
    return { kind: "again", delayMs: FALLBACK_REFRESH_DELAY_MS };
  }

  return { kind: "again", delayMs: Math.max(MIN_REFRESH_DELAY_MS, suggestedAt - referenceNow) };
}

export function stationArrivalsQuery(selection: StationArrivalQuery): PolledQuery<StationArrivalsResponse> {
  return {
    queryKey: ["stationArrivals", stationArrivalSelectionKey(selection)],
    request: async (signal) => withStationArrivalClock(await fetchStationArrivals(selection, { signal })),
    // 멈춘 뒤에는 정류장을 새로 골라야 다시 조회한다.
    nextPoll: (result) => {
      const decision = nextStationArrivalPollFrom(result);
      return decision.kind === "stop" ? { kind: "stop", final: true } : decision;
    },
  };
}

/** 판본 충돌 뒤에는 이전 방문의 ETA를 보존하지 않는다. 새 방문을 선택해야 다시 조회한다. */
export function stationArrivalsResourceFor(
  resource: PolledResource<StationArrivalsResponse>,
): PolledResource<StationArrivalsResponse> {
  return resource.status === "refetchError" && resource.failure.kind === "contract" && resource.failure.status === 409
    ? { status: "loadingError", failure: resource.failure }
    : resource;
}
