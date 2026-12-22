import { fetchFavoriteGroups, fetchHomeFavorites } from "./favorites.api";
import type { FavoriteGroups, HomeFavorites } from "./favorites.types";
import { memberQueryKey } from "./memberQueryKey";
import type { PolledQuery } from "./polledQuery";

/** 즐겨찾기를 바꾼 뒤에는 이 키로 시작하는 조회를 모두 다시 받는다. */
export const favoritesQueryKeyOf = (memberId: string | null) => memberQueryKey(memberId, "favorites");

export function favoriteGroupsQuery(memberId: string): PolledQuery<FavoriteGroups> {
  return {
    queryKey: [...favoritesQueryKeyOf(memberId), "groups"],
    request: (signal) => fetchFavoriteGroups(signal),
  };
}

export function homeFavoritesQuery(memberId: string, groupId: string | undefined): PolledQuery<HomeFavorites> {
  return {
    queryKey: [...favoritesQueryKeyOf(memberId), "home", groupId ?? null],
    request: (signal) => fetchHomeFavorites(groupId, signal),
    expiresAtNextPoll: true,
  };
}
