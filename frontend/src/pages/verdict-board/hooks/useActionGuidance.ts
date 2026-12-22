import { useState } from "react";
import { fetchSalmonAction } from "@/shared/api/salmonAction.api";
import { usePolledResource } from "@/shared/api/polledQuery";
import type { StationArrivalSelection } from "@/shared/api/stationArrivals.types";
import { actionGuidanceOf, type ActionGuidanceView } from "../components/actionGuidance";

/**
 * 선택한 정류장의 연어행동 안내를 주기적으로 조회한다.
 * 서버가 기능이 꺼져 있다고 답하면 이 화면에서는 다시 묻지 않는다.
 */
export function useActionGuidance(selection: StationArrivalSelection | null): ActionGuidanceView {
  const [disabled, setDisabled] = useState(false);
  const resource = usePolledResource(
    disabled || selection === null
      ? null
      : {
          queryKey: ["salmonAction", selection.routeId, selection.stationId, selection.stopSequence],
          request: async (signal) => {
            const result = await fetchSalmonAction(selection, signal);
            if (result.ok && result.body.kind === "DISABLED") {
              setDisabled(true);
            }
            return result;
          },
          expiresAtNextPoll: true,
        },
  );

  return actionGuidanceOf(resource);
}
