import type { PolledQuery } from "./polledQuery";
import { fetchRouteWatch } from "./routeForecast.api";
import type { RouteWatch } from "./routeForecast.types";

export function routeWatchQuery(routeId: string, { revalidate = false } = {}): PolledQuery<RouteWatch> {
  return {
    queryKey: ["routeWatch", routeId],
    request: (signal) => fetchRouteWatch(routeId, { signal, ...(revalidate && { cache: "no-cache" as const }) }),
  };
}
