import { useState } from "react";
import { fetchSalmonAction, type SalmonActionPayload } from "@/shared/api/salmonAction.api";
import { usePolledSubscription, type PolledQuery } from "@/shared/api/polledQuery";
import type { StationArrivalSelection } from "@/shared/api/stationArrivals.types";
import { actionGuidanceOf, type ActionGuidanceView } from "../components/actionGuidance";

function salmonActionQuery(selection: StationArrivalSelection): PolledQuery<SalmonActionPayload> {
  return {
    queryKey: ["salmonAction", selection.routeId, selection.stationId, selection.stopSequence],
    request: (signal) => fetchSalmonAction(selection, signal),
    expiresAtNextPoll: true,
  };
}

/** 판정 보드에서 DISABLED 응답을 받으면 보드를 나갈 때까지 정류장을 바꿔도 연어행동 안내를 다시 요청하지 않는다. */
export function useActionGuidance(selection: StationArrivalSelection | null): ActionGuidanceView {
  const [disabled, setDisabled] = useState(false);
  const { resource, freshSuccess } = usePolledSubscription(
    disabled || selection === null ? null : salmonActionQuery(selection),
  );

  if (freshSuccess?.body.kind === "DISABLED") setDisabled(true);

  return actionGuidanceOf(resource);
}
