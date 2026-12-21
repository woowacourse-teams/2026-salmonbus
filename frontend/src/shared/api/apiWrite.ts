import { useMutation, type UseMutationOptions } from "@tanstack/react-query";
import type { ApiFailure, ApiResult } from "./client";

export interface ApiWrite<Label> {
  operation: () => Promise<ApiResult<unknown>>;
  label: Label;
}

export function apiWriteOptions<Label>(onSuccess: () => void): UseMutationOptions<void, ApiFailure, ApiWrite<Label>> {
  return {
    mutationFn: async ({ operation }) => {
      const result = await operation();
      if (!result.ok) throw result.failure;
    },
    // 다시 조회가 끝나기를 기다리지 않는다. 기다리면 쓰는 중 상태가 다시 조회까지 이어진다.
    onSuccess: () => {
      onSuccess();
    },
    networkMode: "always",
  };
}

/** onSuccess는 컴포넌트가 사라진 뒤에 끝난 쓰기에도 부르고, run에 넘긴 onSettled는 부르지 않는다. */
export function useApiWrite<Label>(onSuccess: () => void) {
  const mutation = useMutation(apiWriteOptions<Label>(onSuccess));
  return {
    pending: mutation.isPending,
    failed: mutation.isError ? { failure: mutation.error, label: mutation.variables.label } : null,
    clearFailure: () => {
      if (mutation.isError) mutation.reset();
    },
    run: (write: ApiWrite<Label>, onSettled: (ok: boolean) => void) =>
      mutation.mutate(write, { onSuccess: () => onSettled(true), onError: () => onSettled(false) }),
  };
}
