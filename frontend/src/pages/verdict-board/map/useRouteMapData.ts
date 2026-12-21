import { useEffect, useEffectEvent, useState } from "react";
import { usePolledResource } from "@/shared/api/polledQuery";
import type { PolledResource } from "@/shared/api/polledResource";
import type { Board } from "@/shared/api/routeForecast.types";
import type { RouteGeometry } from "@/shared/api/routeGeometry.types";
import {
  boardGeometryQuery,
  geometryIdentityOf,
  mapDataFor,
  type LoadedMapData,
  type RouteMapResource,
} from "./routeMapResource";

export type RouteMapGeometryStatus = RouteMapResource["status"];

interface MapDataState {
  polled: PolledResource<RouteGeometry> | null;
  loaded: LoadedMapData | null;
}

export function useRouteMapData(
  board: Board,
  visible: boolean,
  onConflict: () => void,
): RouteMapResource & Pick<LoadedMapData, "retrying"> {
  const { id, referenceVersionId } = board.route;
  const route = { id, referenceVersionId };
  const identity = geometryIdentityOf(route);
  const polled = usePolledResource(visible ? boardGeometryQuery(route) : null);
  const [state, setState] = useState<MapDataState>({ polled: null, loaded: null });
  let loaded = state.loaded?.identity === identity ? state.loaded : null;
  if (state.polled !== polled) {
    loaded = mapDataFor(loaded, route, polled);
    setState({ polled, loaded });
  }

  const reportConflict = useEffectEvent(onConflict);
  const conflicted = loaded?.resource.status === "conflict" ? loaded : null;
  useEffect(() => {
    if (conflicted !== null) reportConflict();
  }, [conflicted]);

  return loaded === null
    ? { status: "loading", data: null, retrying: false }
    : { ...loaded.resource, retrying: loaded.retrying };
}
