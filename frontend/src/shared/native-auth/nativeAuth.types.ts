/** 앱이 Apple, 카카오 SDK로 로그인한다. 앱 app/auth/authMessages.ts가 받는 목록과 같아야 한다. */
export type NativeLoginProvider = "apple" | "kakao";

export interface AuthCommands {
  "auth.signIn": { id: string; provider: NativeLoginProvider; nonce: string };
}

/** 카카오 키 누락 등으로 앱이 해당 로그인을 지원하지 않으면 unavailable을 반환한다. 웹은 WebView에서 로그인을 이어 간다. */
export type NativeSignInFailureReason = "unavailable" | "busy" | "error";

/** id는 auth.signIn의 id다. authorizationCode는 Apple만 준다. */
export type NativeSignInResult =
  | { id: string; provider: NativeLoginProvider; status: "success"; idToken: string; authorizationCode?: string }
  | { id: string; provider: NativeLoginProvider; status: "cancelled" }
  | { id: string; provider: NativeLoginProvider; status: "failed"; reason: NativeSignInFailureReason };

export interface AuthEvents {
  "auth.signInResult": NativeSignInResult;
}
