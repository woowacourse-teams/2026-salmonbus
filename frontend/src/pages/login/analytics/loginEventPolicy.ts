import type { EventMap } from "@/shared/analytics/events";

type LoginEntry = EventMap["login_started"]["entry"];

// 로그인을 시작한 화면마다 복귀 경로가 달라 returnTo로 진입 화면을 구분한다.
export function loginEntryOf(returnTo: string): LoginEntry {
  if (returnTo.startsWith("/routes/")) return "favorite";
  if (returnTo === "/mypage") return "mypage";
  return "home";
}
