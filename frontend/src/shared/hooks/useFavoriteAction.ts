import { useApiWrite } from "@/shared/api/apiWrite";
import type { ApiResult } from "@/shared/api/client";
import { useResultHaptic } from "@/shared/haptic/haptic";
import { useFavorites } from "./useFavorites";
import { favoriteErrorOf, type FavoriteOperation } from "@/shared/utils/favoritePolicy";

interface FavoriteActionOptions {
  /** 화면에서 결과 진동을 활성화하면 run이 서버 응답에 따라 성공 또는 실패 진동을 울린다. */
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
      write.run({ operation, kind }, (ok) => {
        if (resultHaptic) playResultHaptic(ok);
        resolve(ok);
      });
    });
  }
  const failure: FavoriteActionFailure | null =
    write.failed === null
      ? null
      : { operation: write.failed.kind, message: favoriteErrorOf(write.failed.failure, write.failed.kind) };
  return { run, busy: write.pending, failure, error: failure?.message ?? null, clearError: write.clearFailure };
}
