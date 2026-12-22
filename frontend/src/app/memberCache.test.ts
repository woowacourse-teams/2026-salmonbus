import { describe, expect, it } from "@jest/globals";
import { QueryClient } from "@tanstack/react-query";
import { memberQueryKey } from "@/shared/api/memberQueryKey";
import type { AuthState } from "@/shared/auth/authStore";
import { initMemberCache } from "./memberCache";

const memberOf = (id: string, nickname = "살몽"): AuthState => ({
  status: "authenticated",
  member: { id, nickname, provider: "KAKAO" },
});

function cacheAfter(next: AuthState) {
  const client = new QueryClient();
  let state = memberOf("A");
  let notify: () => void = () => undefined;
  initMemberCache(client, {
    subscribe: (listener) => {
      notify = listener;
      return () => undefined;
    },
    authState: () => state,
  });
  client.setQueryData(memberQueryKey("A", "favorites"), "A의 즐겨찾기");
  client.setQueryData(["routeWatch", "1"], "노선");
  state = next;
  notify();
  const cached = [client.getQueryData(memberQueryKey("A", "favorites")), client.getQueryData(["routeWatch", "1"])];
  client.clear();
  return cached;
}

describe("initMemberCache", () => {
  it.each<[string, AuthState]>([
    ["다른 회원으로 바뀌면", memberOf("B")],
    ["로그아웃하면", { status: "anonymous" }],
  ])("%s 이전 회원의 응답만 지운다", (_change, next) => {
    expect(cacheAfter(next)).toEqual([undefined, "노선"]);
  });

  it("같은 회원의 정보만 바뀌면 지우지 않는다", () => {
    expect(cacheAfter(memberOf("A", "새 별명"))).toEqual(["A의 즐겨찾기", "노선"]);
  });
});
