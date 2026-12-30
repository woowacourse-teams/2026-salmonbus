export type GestureHapticKind = "impact" | "selection";

export type ResultHapticKind = "success" | "error";

/**
 * 앱의 app/haptic/playHaptic.ts가 이 타입을 직접 가져오므로 이 파일에 다른 모듈 의존성을 추가하지 않는다.
 * 진동 종류를 변경하면 앱의 타입 검사에서 재생 함수가 빠졌는지 확인한다.
 */
export type HapticKind = GestureHapticKind | ResultHapticKind;

export type HapticCommands = { [Kind in HapticKind as `haptic.${Kind}`]: Record<string, never> };
