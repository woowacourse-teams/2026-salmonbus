import type { FavoriteStatus, HomeFavorite } from "@/shared/api/favorites.types";
import type { Direction } from "@/shared/api/routeForecast.types";

export type FavoriteCardView =
  | { kind: "retry" }
  | { kind: "notice"; status: Exclude<FavoriteStatus, "READY">; direction: Direction | null }
  | { kind: "link"; routeName: string; stopName: string; direction: Direction | null };

/** 서버 응답에 방면이 없으면 즐겨찾기에 저장한 방면을 표시한다. */
export function favoriteCardViewFor(
  favorite: Pick<HomeFavorite, "status" | "route" | "stop">,
  savedDirection: Direction | null,
): FavoriteCardView {
  if (favorite.status === "ERROR") return { kind: "retry" };
  const direction = favorite.stop.direction ?? savedDirection;
  const routeName = favorite.route.displayName;
  const stopName = favorite.stop.name;
  if (!routeName || !stopName) {
    return {
      kind: "notice",
      status: favorite.status === "READY" ? "ERROR" : favorite.status,
      direction: favorite.status === "UNAVAILABLE" ? null : direction,
    };
  }
  return { kind: "link", routeName, stopName, direction };
}
