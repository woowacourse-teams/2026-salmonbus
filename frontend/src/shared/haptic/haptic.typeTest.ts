import { playHaptic } from "./haptic";

// 결과 진동은 응답이 온 뒤 화면에 남아 있을 때만 울려야 해서 playHaptic으로 보내지 않는다.
function rejectsResultHaptic(): void {
  // @ts-expect-error success는 결과 진동이라 playHaptic으로 보낼 수 없다
  playHaptic("success");
  // @ts-expect-error error는 결과 진동이라 playHaptic으로 보낼 수 없다
  playHaptic("error");
}
