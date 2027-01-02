// 메시지 형식을 변경할 때는 frontend/src/shared/bridge/bridge.ts의 파서와 양쪽 테스트도 함께 확인한다.
export const BRIDGE_EVENT = 'salmon:bridge';
export const DOCUMENT_STARTED = 'app.documentStarted';
const MESSAGE_TYPE = /^[a-z][a-zA-Z]{0,31}\.[a-z][a-zA-Z]{0,31}$/;
const MAX_MESSAGE_LENGTH = 4_000_000;

export interface BridgeMessage {
  type: string;
  payload: Record<string, unknown>;
}

export interface AppHost {
  appVersion: string;
  capabilities: readonly string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// 값을 실행 코드가 아니라 문자열 데이터로 넣는다. U+2028, U+2029도 이스케이프한다.
function scriptLiteralFrom(value: unknown): string {
  return JSON.stringify(value).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

/**
 * 새 문서의 응답을 기다리는 동안에도 이전 문서가 메시지를 보낼 수 있다.
 * 앱이 두 문서의 메시지를 구분하도록 웹 코드 실행 전에 문서 시작을 알린다.
 */
export function appBootstrapScriptFor(app: AppHost): string {
  const value = scriptLiteralFrom(JSON.stringify({ appVersion: app.appVersion, capabilities: app.capabilities }));
  const started = scriptLiteralFrom(JSON.stringify({ v: 1, type: DOCUMENT_STARTED, payload: {} }));
  return `
    (function () {
      var app = JSON.parse(${value});
      Object.freeze(app.capabilities);
      Object.defineProperty(window, '__SALMONBUS_APP__', { configurable: true, value: Object.freeze(app) });
      var announceStart = function () {
        if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(${started});
      };
      announceStart();
      window.addEventListener('pageshow', function (event) {
        if (event.persisted) announceStart();
      });
    })();
    true;
  `;
}

export function bridgeMessageFrom(raw: string): BridgeMessage | null {
  if (raw.length > MAX_MESSAGE_LENGTH) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(value) || value.v !== 1) return null;
  if (typeof value.type !== 'string' || !MESSAGE_TYPE.test(value.type)) return null;
  if (!isRecord(value.payload)) return null;
  return { type: value.type, payload: value.payload };
}

/**
 * WebView에 로그인 제공자의 페이지가 열려 있을 수 있다.
 * targetOrigin을 지정하면 토큰이 다른 사이트로 전달되지 않도록 스크립트 실행 시점에 문서의 origin을 확인한다.
 */
export function bridgeEventScriptFor(message: BridgeMessage, targetOrigin?: string): string {
  const envelope = scriptLiteralFrom(JSON.stringify({ v: 1, type: message.type, payload: message.payload }));
  const dispatch = `window.dispatchEvent(new CustomEvent(${scriptLiteralFrom(BRIDGE_EVENT)}, { detail: JSON.parse(${envelope}) }));`;
  if (targetOrigin === undefined) return `${dispatch} true;`;
  return `if (window.location.origin === ${scriptLiteralFrom(targetOrigin)}) { ${dispatch} } true;`;
}
