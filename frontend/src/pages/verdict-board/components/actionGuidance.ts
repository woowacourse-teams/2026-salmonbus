import type { PolledResource } from "@/shared/api/polledResource";
import { isRecord } from "@/shared/utils/valueGuards";

export type ActionGuidanceView =
  { status: "hidden"; reason: "NOT_AVAILABLE" | "PAYLOAD_REJECTED" } | { status: "shown"; line: string };

export const HIDDEN_GUIDANCE: ActionGuidanceView = { status: "hidden", reason: "NOT_AVAILABLE" };

/** 서버가 판정 결과에 안내 문구를 보내지 않으면 조회를 비활성화했을 때처럼 안내를 숨긴다. */
export function actionGuidanceFrom(payload: unknown): ActionGuidanceView {
  if (!isRecord(payload)) {
    return { status: "hidden", reason: "PAYLOAD_REJECTED" };
  }
  if (payload.kind === "DISABLED") {
    return HIDDEN_GUIDANCE;
  }
  if (payload.kind !== "DECIDED") {
    return { status: "hidden", reason: "PAYLOAD_REJECTED" };
  }
  if (payload.guidance === undefined) {
    return HIDDEN_GUIDANCE;
  }
  if (typeof payload.guidance !== "string" || payload.guidance.trim() === "") {
    return { status: "hidden", reason: "PAYLOAD_REJECTED" };
  }
  if ("seatAvailableProbability" in payload) {
    return { status: "hidden", reason: "PAYLOAD_REJECTED" };
  }
  return { status: "shown", line: payload.guidance };
}

/**
 * 안내 문구가 깜빡이지 않도록 재조회 중에는 직전 문구를 유지한다.
 * 재조회에 실패하면 이전 판정이 여전히 유효한지 확인할 수 없어 안내를 숨긴다.
 */
export function actionGuidanceOf(resource: PolledResource<unknown>): ActionGuidanceView {
  if (resource.status !== "success") {
    return HIDDEN_GUIDANCE;
  }
  return actionGuidanceFrom(resource.latestSuccess.body);
}
