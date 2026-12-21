import type { ApiError, ApiResult, ApiSuccess } from "@/shared/api/client";
import type { PolledQuery } from "@/shared/api/polledQuery";
import type { PolledResource } from "@/shared/api/polledResource";
import { nextPollFrom, type PollDecision } from "@/shared/api/pollSchedule";
import { fetchRouteGeometry } from "@/shared/api/routeGeometry.api";
import type { RouteGeometry } from "@/shared/api/routeGeometry.types";
import { routeGeometryMapDataFor } from "./routeGeometryMapData";
import type { RouteMapData } from "./routeMapModel";

const RETRY_DELAY_MS = 60_000;

export type RouteMapResource =
  | { status: "loading" | "retrying" | "error" | "conflict"; data: null }
  | { status: "preparing" | "generating" | "withheld"; data: RouteMapData | null }
  | { status: "ready"; data: RouteMapData };

export interface LoadedMapData {
  identity: string;
  revision: string | null;
  resource: RouteMapResource;
  retrying: boolean;
}

export type GeometryFailureDecision =
  { kind: "conflict" } | { kind: "keepReadyMap" } | { kind: "retry"; delayMs: number } | { kind: "stop" };

export function geometryFailureDecisionFor(result: ApiError, hasReadyMap: boolean): GeometryFailureDecision {
  const { failure } = result;
  if (failure.kind === "contract" && failure.status === 409 && failure.error.code === "REFERENCE_VERSION_CONFLICT") {
    return { kind: "conflict" };
  }
  if (hasReadyMap) return { kind: "keepReadyMap" };
  const poll = nextPollFrom(result);
  return failure.kind !== "malformed" && poll.kind === "again"
    ? { kind: "retry", delayMs: Math.max(RETRY_DELAY_MS, poll.delayMs) }
    : { kind: "stop" };
}

/** 조회가 실패해도 같은 판본에서 이전에 검증된 지도 데이터는 계속 사용한다. */
export function failedMapDataFrom(previous: LoadedMapData | null, identity: string, retrying: boolean): LoadedMapData {
  return previous?.identity === identity && (previous.resource.status === "withheld" || previous.resource.data !== null)
    ? { identity, revision: previous.revision, resource: previous.resource, retrying }
    : { identity, revision: null, resource: { status: retrying ? "retrying" : "error", data: null }, retrying };
}

export interface LoadedGeometry {
  revision: string | null;
  resource: RouteMapResource;
  preparing: boolean;
}

export function loadedGeometryFor(
  geometry: RouteGeometry,
  route: { id: string; referenceVersionId: string },
): LoadedGeometry {
  const revision = typeof geometry.geometryRevision === "string" ? geometry.geometryRevision : null;
  const data = routeGeometryMapDataFor(geometry, route);
  const reason = geometry.status === "UNAVAILABLE" ? geometry.reason : null;
  const preparing = reason === "NOT_COLLECTED" || reason === "GENERATION_PENDING";
  const resource: RouteMapResource = preparing
    ? { status: reason === "GENERATION_PENDING" ? "generating" : "preparing", data }
    : reason === "DISPLAY_WITHHELD"
      ? { status: "withheld", data }
      : data === null
        ? { status: "error", data: null }
        : { status: "ready", data };
  return { revision, resource, preparing };
}

/** 개정과 상태가 그대로면 이전 지도 데이터 객체를 유지해 지도를 다시 만들지 않는다. */
export function loadedMapDataFrom(
  previous: LoadedMapData | null,
  identity: string,
  { revision, resource }: Pick<LoadedGeometry, "revision" | "resource">,
): LoadedMapData {
  return revision !== null &&
    previous?.identity === identity &&
    previous.revision === revision &&
    previous.resource.status === resource.status
    ? { identity, revision, resource: previous.resource, retrying: false }
    : { identity, revision, resource, retrying: false };
}

const PREPARING_POLL_DELAY_MS = 60_000;

interface GeometryRoute {
  id: string;
  referenceVersionId: string;
}

export function geometryIdentityOf(route: GeometryRoute): string {
  return JSON.stringify([route.id, route.referenceVersionId]);
}

/** 준비 중이면 1분 뒤 다시 조회한다. 판본 충돌 뒤로는 화면 복귀나 연결 복구에도 다시 조회하지 않는다. */
export function nextGeometryPollFor(
  route: GeometryRoute,
  result: ApiResult<RouteGeometry>,
  latestSuccess: ApiSuccess<RouteGeometry> | null,
): PollDecision {
  if (result.ok) {
    return loadedGeometryFor(result.body, route).preparing
      ? { kind: "again", delayMs: PREPARING_POLL_DELAY_MS }
      : { kind: "stop" };
  }
  const hasReadyMap =
    latestSuccess !== null && loadedGeometryFor(latestSuccess.body, route).resource.status === "ready";
  const decision = geometryFailureDecisionFor(result, hasReadyMap);
  if (decision.kind === "retry") return { kind: "again", delayMs: decision.delayMs };
  return { kind: "stop", final: decision.kind === "conflict" };
}

export function boardGeometryQuery(route: GeometryRoute): PolledQuery<RouteGeometry> {
  return {
    queryKey: ["routeGeometry", "board", route.id, route.referenceVersionId],
    request: (signal) => fetchRouteGeometry(route.id, { signal, referenceVersionId: route.referenceVersionId }),
    nextPoll: (result, latestSuccess) => nextGeometryPollFor(route, result, latestSuccess),
  };
}

/** 조회 상태가 바뀔 때마다 지도에 넘길 데이터를 다시 정한다. 조회를 멈춘 동안(idle)에는 이전 데이터를 그대로 쓴다. */
export function mapDataFor(
  previous: LoadedMapData | null,
  route: GeometryRoute,
  polled: PolledResource<RouteGeometry>,
): LoadedMapData | null {
  const identity = geometryIdentityOf(route);
  const current = previous?.identity === identity ? previous : null;
  if (polled.status === "idle" || polled.status === "pending") return current;
  if (polled.status === "success") {
    return loadedMapDataFrom(current, identity, loadedGeometryFor(polled.latestSuccess.body, route));
  }
  const shown =
    current ??
    (polled.status === "refetchError"
      ? loadedMapDataFrom(null, identity, loadedGeometryFor(polled.latestSuccess.body, route))
      : null);
  const decision = geometryFailureDecisionFor(
    { ok: false, failure: polled.failure },
    shown?.resource.status === "ready",
  );
  switch (decision.kind) {
    case "conflict":
      return { identity, revision: null, resource: { status: "conflict", data: null }, retrying: false };
    case "keepReadyMap":
      return shown;
    case "retry":
      return failedMapDataFrom(shown, identity, true);
    case "stop":
      return failedMapDataFrom(shown, identity, false);
  }
}
