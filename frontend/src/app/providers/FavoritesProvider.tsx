import { useCallback, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { FAVORITES_QUERY_KEY, favoriteGroupsQuery } from "@/shared/api/favorites.query";
import { usePolledQuery } from "@/shared/api/polledQuery";
import { latestSuccessOf } from "@/shared/api/polledResource";
import { useAuth } from "@/shared/hooks/useAuth";
import { FavoritesContext } from "@/shared/hooks/useFavorites";

interface FavoritesProviderProps {
  children: ReactNode;
}

export function FavoritesProvider({ children }: FavoritesProviderProps) {
  const { state: auth } = useAuth();
  const memberId = auth.status === "authenticated" ? auth.member.id : null;
  const queryClient = useQueryClient();
  const { resource, requestState } = usePolledQuery(memberId === null ? null : favoriteGroupsQuery(memberId));
  const reload = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: FAVORITES_QUERY_KEY });
  }, [queryClient]);
  const groups = latestSuccessOf(resource)?.body.groups ?? [];
  return (
    <FavoritesContext value={{ auth, memberId, resource, requestState, groups, reload }}>{children}</FavoritesContext>
  );
}
