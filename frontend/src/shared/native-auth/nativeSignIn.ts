import type { BridgeWindow } from "../bridge/bridge";
import { issueNativeNonce, signInWithIdToken, withdrawAppleWithCode } from "../api/auth.api";
import type { LoginProvider } from "../api/auth.types";
import type { ApiFailure } from "../api/client";
import { isNativeSignInSupported, requestNativeSignIn } from "./nativeAuth";
import type { NativeLoginProvider } from "./nativeAuth.types";

/** unsupported면 웹 로그인(WebView 안 제공자 화면)으로 간다. */
export type InAppSignInOutcome = "signedIn" | "cancelled" | "failed" | "unsupported";
export type InAppWithdrawalOutcome = "withdrawn" | "cancelled" | "failed" | "unsupported";

const NATIVE_PROVIDERS = { KAKAO: "kakao", APPLE: "apple" } as const satisfies Record<
  LoginProvider,
  NativeLoginProvider
>;

/**
 * 개발과 운영 환경의 배포 시점이 달라 nonce 요청의 404 응답으로 API 지원 여부를 구분한다.
 * API가 없거나 앱이 auth.signIn 또는 해당 로그인 제공자를 지원하지 않으면 unsupported를 반환한다.
 */
export async function signInInApp(provider: LoginProvider, bridgeWindow?: BridgeWindow): Promise<InAppSignInOutcome> {
  if (!isNativeSignInSupported(bridgeWindow)) return "unsupported";
  const nativeProvider = NATIVE_PROVIDERS[provider];
  const issued = await issueNativeNonce(nativeProvider);
  if (!issued.ok) return isNotFound(issued.failure) ? "unsupported" : "failed";
  const { nonce } = issued.body;
  const result = await requestNativeSignIn(nativeProvider, nonce, bridgeWindow);
  if (result.status === "cancelled") return "cancelled";
  if (result.status === "failed") return result.reason === "unavailable" ? "unsupported" : "failed";
  const credential =
    result.authorizationCode === undefined
      ? { idToken: result.idToken, nonce }
      : { idToken: result.idToken, nonce, authorizationCode: result.authorizationCode };
  const signedIn = await signInWithIdToken(nativeProvider, credential);
  return signedIn.ok ? "signedIn" : "failed";
}

/**
 * Apple 탈퇴 API와 함께 배포되는 nonce API로 앱 내 탈퇴 지원 여부를 먼저 확인한다(SAL-318).
 * 앱에서 재인증을 마친 사용자가 웹에서 다시 인증하는 일을 막기 위해서다.
 */
export async function withdrawAppleInApp(bridgeWindow?: BridgeWindow): Promise<InAppWithdrawalOutcome> {
  if (!isNativeSignInSupported(bridgeWindow)) return "unsupported";
  const issued = await issueNativeNonce("apple");
  if (!issued.ok) return isNotFound(issued.failure) ? "unsupported" : "failed";
  const result = await requestNativeSignIn("apple", issued.body.nonce, bridgeWindow);
  if (result.status === "cancelled") return "cancelled";
  if (result.status === "failed") return result.reason === "unavailable" ? "unsupported" : "failed";
  if (result.authorizationCode === undefined) return "failed";
  const withdrawn = await withdrawAppleWithCode(result.authorizationCode);
  return withdrawn.ok ? "withdrawn" : "failed";
}

function isNotFound(failure: ApiFailure): boolean {
  return "status" in failure && failure.status === 404;
}
