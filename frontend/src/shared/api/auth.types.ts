export type LoginProvider = "KAKAO" | "APPLE";

export interface Member {
  id: string;
  nickname: string;
  provider: LoginProvider;
}

export type AuthSession =
  | { authenticated: true; refreshable: false; member: Member }
  | { authenticated: false; refreshable: boolean; member?: never };

/** 앱 SDK에서 받은 ID 토큰과 토큰 발급을 요청할 때 전달한 서버 nonce다. Apple 로그인에만 authorizationCode가 포함된다. */
export interface NativeCredential {
  idToken: string;
  nonce: string;
  authorizationCode?: string;
}
