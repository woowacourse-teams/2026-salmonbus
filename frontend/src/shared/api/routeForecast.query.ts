import type { PolledQuery } from "./polledQuery";
import { fetchRouteWatch } from "./routeForecast.api";
import type { RouteWatch } from "./routeForecast.types";

/** revalidate를 켜면 브라우저 HTTP 캐시를 건너뛰고 서버에 다시 확인한다. */
export function routeWatchQuery(routeId: string, { revalidate = false } = {}): PolledQuery<RouteWatch> {
  return {
    queryKey: ["routeWatch", routeId],
    request: (signal) => fetchRouteWatch(routeId, { signal, ...(revalidate && { cache: "no-cache" as const }) }),
  };
}
