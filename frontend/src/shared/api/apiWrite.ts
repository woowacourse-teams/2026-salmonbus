import { useMutation, type UseMutationOptions } from "@tanstack/react-query";
import type { ApiFailure, ApiResult } from "./client";

export interface ApiWrite<Kind> {
  operation: () => Promise<ApiResult<unknown>>;
  kind: Kind;
}

export function apiWriteOptions<Kind>(onSuccess: () => void): UseMutationOptions<void, ApiFailure, ApiWrite<Kind>> {
  return {
    mutationFn: async ({ operation }) => {
      const result = await operation();
      if (!result.ok) throw result.failure;
    },
    // 저장 후 재조회가 끝날 때까지 pending 상태가 이어지지 않도록 onSuccess의 반환값을 기다리지 않는다.
    onSuccess: () => {
      onSuccess();
    },
    networkMode: "always",
  };
}

/** 요청이 끝나기 전에 컴포넌트가 언마운트되면 성공 시 onSuccess는 실행되지만 run에 전달한 onSettled는 실행되지 않는다. */
export function useApiWrite<Kind>(onSuccess: () => void) {
  const mutation = useMutation(apiWriteOptions<Kind>(onSuccess));
  return {
    pending: mutation.isPending,
    failed: mutation.isError ? { failure: mutation.error, kind: mutation.variables.kind } : null,
    clearFailure: () => {
      if (mutation.isError) mutation.reset();
    },
    run: (write: ApiWrite<Kind>, onSettled: (ok: boolean) => void) =>
      mutation.mutate(write, { onSuccess: () => onSettled(true), onError: () => onSettled(false) }),
  };
}
