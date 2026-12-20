import { useMemo } from "react";
import { usePolledResource } from "@/shared/api/polledQuery";
import { PENDING_RESOURCE, type PolledResource } from "@/shared/api/polledResource";
import { stationArrivalsQuery, stationArrivalsResourceFor } from "@/shared/api/stationArrivalsPolling";
import type { StationArrivalQuery, StationArrivalsResponse } from "@/shared/api/stationArrivals.types";

export type { StationArrivalSelection } from "@/shared/api/stationArrivals.types";

export function useStationArrivals(selection: StationArrivalQuery | null): PolledResource<StationArrivalsResponse> {
  const resource = usePolledResource(selection === null ? null : stationArrivalsQuery(arrivalQueryOf(selection)));
  return useMemo(
    () => (resource.status === "idle" ? PENDING_RESOURCE : stationArrivalsResourceFor(resource)),
    [resource],
  );
}

/** 요청에 쓰는 필드만 남긴다. 호출부가 다른 필드를 함께 넘겨도 같은 조회로 본다. */
function arrivalQueryOf(selection: StationArrivalQuery): StationArrivalQuery {
  if (!("routeId" in selection)) return { stationId: selection.stationId };
  const { stationId, routeId, referenceVersionId, stopSequence, direction } = selection;
  return { stationId, routeId, referenceVersionId, stopSequence, direction };
}
