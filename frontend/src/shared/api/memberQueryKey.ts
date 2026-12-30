import type { QueryKey } from "@tanstack/react-query";

/** 회원이 바뀌면 이전 회원의 캐시를 한 번에 삭제할 수 있도록 회원별 쿼리 키의 앞부분을 통일한다. */
export function memberQueryKey(memberId: string | null, ...rest: readonly unknown[]): QueryKey {
  return ["member", memberId, ...rest];
}
