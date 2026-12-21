import { useApiWrite } from "@/shared/api/apiWrite";
import type { ApiResult } from "@/shared/api/client";
import { useResultHaptic } from "@/shared/haptic/haptic";
import { useFavorites } from "./useFavorites";
import { favoriteErrorOf, type FavoriteOperation } from "@/shared/utils/favoritePolicy";

interface FavoriteActionOptions {
  /** 켜면 응답에 맞춰 결과 진동을 울린다. 켤지는 화면이 정하고, 언제 울릴지는 결과를 아는 run이 정한다. */
  resultHaptic?: boolean;
  kind: FavoriteOperation;
}

interface FavoriteActionFailure {
  operation: FavoriteOperation;
  message: string;
}

export function useFavoriteAction() {
  const { reload } = useFavorites();
  const playResultHaptic = useResultHaptic();
  const write = useApiWrite<FavoriteOperation>(reload);
  /** 쓰기가 끝나면 성공 여부를 돌려준다. 그 전에 컴포넌트가 사라지면 끝나지 않는다. */
  function run(
    operation: () => Promise<ApiResult<unknown>>,
    { resultHaptic = false, kind }: FavoriteActionOptions,
  ): Promise<boolean> {
    if (write.pending) return Promise.resolve(false);
    return new Promise((resolve) => {
      write.run({ operation, label: kind }, (ok) => {
        if (resultHaptic) playResultHaptic(ok);
        resolve(ok);
      });
    });
  }
  const failure: FavoriteActionFailure | null =
    write.failed === null
      ? null
      : { operation: write.failed.label, message: favoriteErrorOf(write.failed.failure, write.failed.label) };
  return { run, busy: write.pending, failure, error: failure?.message ?? null, clearError: write.clearFailure };
}
