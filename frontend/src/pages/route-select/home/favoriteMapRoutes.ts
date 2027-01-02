import type { ApiResult } from "@/shared/api/client";
import type { PolledQuery } from "@/shared/api/polledQuery";
import { nextPollFrom, type PollDecision } from "@/shared/api/pollSchedule";
import type { Direction } from "@/shared/api/routeForecast.types";
import { fetchRouteGeometry } from "@/shared/api/routeGeometry.api";
import type { RouteGeometry } from "@/shared/api/routeGeometry.types";
import type { GeoCoordinate, RouteMapData } from "../../verdict-board/map/routeMapModel";
import type { Point } from "./homeMapData";

export function favoriteMapRoutesOf(
  favorites: readonly { routeId: string; direction: Direction }[],
): Map<string, Direction> {
  const directions = new Map<string, Direction>();
  for (const { routeId, direction } of favorites) {
    if (!directions.has(routeId)) directions.set(routeId, direction);
  }
  return directions;
}

export function nextGeometryPollFrom(result: ApiResult<RouteGeometry>): PollDecision {
  return result.ok && result.body.reason !== "GENERATION_PENDING" && result.body.reason !== "NOT_COLLECTED"
    ? { kind: "stop" }
    : nextPollFrom(result);
}

export function favoriteMapGeometryQuery(routeId: string): PolledQuery<RouteGeometry> {
  return {
    queryKey: ["routeGeometry", "favoriteMap", routeId],
    request: (signal) => fetchRouteGeometry(routeId, { signal }),
    nextPoll: nextGeometryPollFrom,
  };
}

export function overviewPathsOf(data: RouteMapData | null, fullPath: GeoCoordinate[] | undefined): Point[][] {
  if (data === null) return [];
  const coordinates = data.paths.map((path) => path.coordinates);
  if (fullPath) coordinates.push(fullPath);
  return coordinates
    .filter((path) => path.length > 1)
    .map((path) => path.map(({ longitude, latitude }): Point => [longitude, latitude]));
}
