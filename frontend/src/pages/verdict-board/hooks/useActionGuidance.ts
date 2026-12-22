import { useState } from "react";
import { fetchSalmonAction } from "@/shared/api/salmonAction.api";
import { usePolledResourceWithMeta } from "@/shared/api/polledQuery";
import type { StationArrivalSelection } from "@/shared/api/stationArrivals.types";
import { actionGuidanceOf, type ActionGuidanceView } from "../components/actionGuidance";

/**
 * 선택한 정류장의 연어행동 안내를 주기적으로 조회한다.
 * 이번 방문에 DISABLED를 받으면 정류장을 바꿔도 안내를 다시 요청하지 않는다.
 */
export function useActionGuidance(selection: StationArrivalSelection | null): ActionGuidanceView {
  const [disabled, setDisabled] = useState(false);
  const { resource, isFetchedAfterMount } = usePolledResourceWithMeta(
    disabled || selection === null
      ? null
      : {
          queryKey: ["salmonAction", selection.routeId, selection.stationId, selection.stopSequence],
          request: (signal) => fetchSalmonAction(selection, signal),
          expiresAtNextPoll: true,
        },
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
