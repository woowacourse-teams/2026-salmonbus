import { useState } from "react";
import { fetchSalmonAction, type SalmonActionPayload } from "@/shared/api/salmonAction.api";
import { usePolledResourceWithMeta, type PolledQuery } from "@/shared/api/polledQuery";
import type { StationArrivalSelection } from "@/shared/api/stationArrivals.types";
import { actionGuidanceOf, type ActionGuidanceView } from "../components/actionGuidance";

function salmonActionQuery(selection: StationArrivalSelection): PolledQuery<SalmonActionPayload> {
  return {
    queryKey: ["salmonAction", selection.routeId, selection.stationId, selection.stopSequence],
    request: (signal) => fetchSalmonAction(selection, signal),
    expiresAtNextPoll: true,
  };
}

/**
 * 선택한 정류장의 연어행동 안내를 주기적으로 조회한다.
 * 이번 방문에 DISABLED를 받으면 정류장을 바꿔도 안내를 다시 요청하지 않는다.
 */
export function useActionGuidance(selection: StationArrivalSelection | null): ActionGuidanceView {
  const [disabled, setDisabled] = useState(false);
  const { resource, isFetchedAfterMount } = usePolledResourceWithMeta(
    disabled || selection === null ? null : salmonActionQuery(selection),
  );

  // 이전 방문 때 캐시에 남은 DISABLED로 이번 방문의 첫 요청을 막지 않는다.
  if (
    !disabled &&
    isFetchedAfterMount &&
    resource.status === "success" &&
    resource.latestSuccess.body.kind === "DISABLED"
  ) {
    setDisabled(true);
  }

  return actionGuidanceOf(resource);
}
