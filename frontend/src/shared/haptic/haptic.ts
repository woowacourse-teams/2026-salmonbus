import { sendToApp, type BridgeWindow } from "../bridge/bridge";
import { useStillOnScreen } from "../routing/stillOnScreen";
import type { GestureHapticKind, HapticKind } from "./haptic.types";

function sendHaptic(kind: HapticKind, bridgeWindow?: BridgeWindow): void {
  sendToApp(`haptic.${kind}`, {}, bridgeWindow);
}

/** 사용자 조작으로 값이 실제로 바뀐 경우에만 이벤트 핸들러에서 호출한다. */
export function playHaptic(kind: GestureHapticKind, bridgeWindow?: BridgeWindow): void {
  sendHaptic(kind, bridgeWindow);
}

/** 서버 응답이 도착하기 전에 사용자가 화면을 떠나면 결과 진동을 울리지 않는다. */
export function useResultHaptic(): (ok: boolean) => void {
  const isStillOnScreen = useStillOnScreen();
  return (ok) => {
    if (isStillOnScreen()) sendHaptic(ok ? "success" : "error");
  };
}
