import { useMemo, useState } from "react";
import { usePolledRefetch, usePolledResources, type PolledQuery } from "@/shared/api/polledQuery";
import { latestSuccessOf } from "@/shared/api/polledResource";
import { fetchStationTile, type StationTileResult } from "@/shared/api/stationMap.api";
import type { HomeStop } from "./homeMapData";

const PENDING_TILE_POLL_DELAY_MS = 15_000;

/** 준비 중인 타일만 15초 뒤 다시 조회한다. 다 받은 타일은 캐시에 있는 동안 다시 조회하지 않는다. */
function stationTileQuery(tile: string): PolledQuery<StationTileResult> {
  return {
    queryKey: ["stationTile", tile],
    request: (signal) => fetchStationTile(tile, signal),
    nextPoll: (result) => {
      if (!result.ok) return { kind: "stop" };
      return result.body.status === "PENDING"
        ? { kind: "again", delayMs: PENDING_TILE_POLL_DELAY_MS }
        : { kind: "stop", final: true };
    },
  };
}

export function useHomeStations(tileKey: string) {
  const [catalogUnavailable, setCatalogUnavailable] = useState(false);
  const queries = useMemo(
    () => (tileKey && !catalogUnavailable ? tileKey.split(",").map(stationTileQuery) : []),
    [tileKey, catalogUnavailable],
  );
  const resources = usePolledResources(queries);
  const refetch = usePolledRefetch();
  const failed = queries.flatMap((query, index) => {
    const resource = resources[index];
    return resource?.status === "loadingError" || resource?.status === "refetchError"
      ? [{ query, failure: resource.failure }]
      : [];
  });
  // 서버에 정류장 타일 API가 없으면 이 화면에서는 다시 묻지 않는다.
  if (
    !catalogUnavailable &&
    failed.some(({ failure }) => failure.kind === "contract" && failure.error.code === "ENDPOINT_NOT_FOUND")
  ) {
    setCatalogUnavailable(true);
  }

  const stops = useMemo(() => {
    const stopsById = new Map<string, HomeStop>();
    for (const resource of resources) {
      for (const { stationId, name, point } of latestSuccessOf(resource)?.body.stations ?? []) {
        stopsById.set(stationId, { id: stationId, name, point: [point.x, point.y], routes: [], source: "station-api" });
      }
    }
    return [...stopsById.values()];
  }, [resources]);

  return {
    stops,
    catalogUnavailable,
    hasError: !catalogUnavailable && failed.length > 0,
    retry: () => failed.forEach(({ query }) => refetch(query)),
  };
}
