import { usePolledResource } from "@/shared/api/polledQuery";
import { PENDING_RESOURCE, type PolledResource } from "@/shared/api/polledResource";
import { stationArrivalsQuery } from "@/shared/api/stationArrivalsPolling";
import type { StationArrivalQuery, StationArrivalsResponse } from "@/shared/api/stationArrivals.types";

export type { StationArrivalSelection } from "@/shared/api/stationArrivals.types";

export function useStationArrivals(selection: StationArrivalQuery | null): PolledResource<StationArrivalsResponse> {
  const resource = usePolledResource(selection === null ? null : stationArrivalsQuery(arrivalQueryOf(selection)));
  return resource.status === "idle" ? PENDING_RESOURCE : resource;
}

/** 호출부에서 추가로 전달한 속성이 캐시 키에 포함되지 않도록 요청에 필요한 필드만 추린다. */
function arrivalQueryOf(selection: StationArrivalQuery): StationArrivalQuery {
  if (!("routeId" in selection)) return { stationId: selection.stationId };
  const { stationId, routeId, referenceVersionId, stopSequence, direction } = selection;
  return { stationId, routeId, referenceVersionId, stopSequence, direction };
}
