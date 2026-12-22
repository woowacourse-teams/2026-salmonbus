import type { QueryClient } from "@tanstack/react-query";
import { memberQueryKey } from "@/shared/api/memberQueryKey";
import type { AuthState } from "@/shared/auth/authStore";
import { memberIdOf } from "@/shared/hooks/useAuth";

interface AuthSource {
  subscribe: (listener: () => void) => () => void;
  authState: () => AuthState;
}

// 서버는 쿠키로 회원을 정한다. 다른 탭에서 계정을 바꾸면 이 탭이 알기 전에 받은 응답이 이전 회원의 키에 담길 수 있다.
export function initMemberCache(client: QueryClient, { subscribe, authState }: AuthSource): () => void {
  let memberId = memberIdOf(authState());
  return subscribe(() => {
    const previous = memberId;
    memberId = memberIdOf(authState());
    if (typeof previous === "string" && previous !== memberId) {
      client.removeQueries({ queryKey: memberQueryKey(previous) });
    }
  });
}
