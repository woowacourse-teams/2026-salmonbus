import type { QueryKey } from "@tanstack/react-query";

/** 회원의 데이터를 담는 조회는 모두 이 키로 시작한다. 회원이 바뀌면 이 키로 찾아 한 번에 지운다. */
export function memberQueryKey(memberId: string | null, ...rest: readonly unknown[]): QueryKey {
  return ["member", memberId, ...rest];
}
