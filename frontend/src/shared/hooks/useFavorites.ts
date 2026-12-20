import { createContext, useContext } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { homeFavoritesQuery } from "@/shared/api/favorites.query";
import type { FavoriteGroup, FavoriteGroups, HomeFavorites } from "@/shared/api/favorites.types";
import {
  refetchPolledQuery,
  usePolledQuery,
  type PolledRequest,
  type PolledRequestState,
} from "@/shared/api/polledQuery";
import type { PolledResource } from "@/shared/api/polledResource";
import type { AuthState } from "./useAuth";

export interface FavoritesContextValue {
  auth: AuthState;
  memberId: string | null;
  resource: PolledResource<FavoriteGroups>;
  requestState: PolledRequestState;
  groups: FavoriteGroup[];
  reload: () => void;
}

export const FavoritesContext = createContext<FavoritesContextValue | null>(null);

export function useFavorites() {
  const value = useContext(FavoritesContext);
  if (value === null) throw new Error("FavoritesProvider 안에서 사용해야 합니다.");
  return value;
}

export type HomeFavoritesSelection = { kind: "all" } | { kind: "group"; groupId: string };

export function useHomeFavorites(
  selection: HomeFavoritesSelection | null,
): PolledRequest<HomeFavorites> & { retry: () => void } {
  const { memberId } = useFavorites();
  const queryClient = useQueryClient();
  const query =
    memberId === null || selection === null
      ? null
      : homeFavoritesQuery(memberId, selection.kind === "group" ? selection.groupId : undefined);
  const request = usePolledQuery(query);
  return {
    ...request,
    retry: () => {
      if (query !== null) refetchPolledQuery(queryClient, query);
    },
  };
}
