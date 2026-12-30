import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import { initializeKakaoSDK } from '@react-native-kakao/core';
import { login as loginWithKakao } from '@react-native-kakao/user';
import { isCancellation, type SignInRequest, type SignInResult } from './authMessages';
import { settleWithin } from './settleWithin';

const KAKAO_NATIVE_APP_KEY = process.env.EXPO_PUBLIC_KAKAO_NATIVE_APP_KEY;
// 사용자가 카카오톡에서 로그인하지 않고 앱으로 돌아오면 카카오 SDK가 응답하지 않는다.
// 대기 시간은 카카오 계정의 아이디와 비밀번호를 입력할 수 있을 만큼 길게 잡는다.
const SIGN_IN_TIMEOUT_MS = 3 * 60 * 1000;

interface Credential {
  idToken: string;
  authorizationCode?: string;
}

let kakaoInitialization: Promise<void> | null = null;

/** 웹이 응답을 받지 못하면 로그인 버튼이 비활성화된 채로 남는다. 실패해도 Promise를 거부하지 않고 결과를 반환한다. */
export async function signInNatively({ id, provider, nonce }: SignInRequest): Promise<SignInResult> {
  try {
    const credential = await settleWithin(
      provider === 'apple' ? appleCredentialFor(nonce) : kakaoCredentialFor(nonce),
      SIGN_IN_TIMEOUT_MS,
    );
    if (credential === null) return { id, provider, status: 'failed', reason: 'unavailable' };
    return { id, provider, status: 'success', ...credential };
  } catch (error) {
    if (isCancellation(error)) return { id, provider, status: 'cancelled' };
    if (__DEV__) console.warn(`${provider} 네이티브 로그인에 실패했습니다`, error);
    return { id, provider, status: 'failed', reason: 'error' };
  }
}

// Apple은 받은 nonce를 그대로 ID 토큰에 넣는다. 서버가 웹이 받은 nonce의 SHA-256(hex)과 비교한다.
async function appleCredentialFor(nonce: string): Promise<Credential | null> {
  if (!(await AppleAuthentication.isAvailableAsync())) return null;
  const hashedNonce = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, nonce);
  const { identityToken, authorizationCode } = await AppleAuthentication.signInAsync({
    requestedScopes: [],
    nonce: hashedNonce,
  });
  if (identityToken === null || authorizationCode === null) {
    throw new Error('Apple이 ID 토큰이나 인가 코드를 주지 않았습니다');
  }
  return { idToken: identityToken, authorizationCode };
}

// 카카오톡이 있으면 카카오톡 앱으로, 없거나 카카오톡 로그인이 안 되면 SDK가 카카오 계정 로그인으로 바꾼다.
async function kakaoCredentialFor(nonce: string): Promise<Credential | null> {
  if (!KAKAO_NATIVE_APP_KEY) return null;
  // 빌드에 카카오 네이티브 모듈이 빠지면 초기화를 재시도해도 실패하므로 WebView 로그인으로 전환한다.
  try {
    kakaoInitialization ??= initializeKakaoSDK(KAKAO_NATIVE_APP_KEY);
    await kakaoInitialization;
  } catch {
    return null;
  }
  const token = await loginWithKakao({ nonce });
  if (!token.idToken) {
    throw new Error('카카오가 ID 토큰을 주지 않았습니다. 카카오 앱의 OpenID Connect 설정을 확인해 주세요');
  }
  return { idToken: token.idToken };
}
