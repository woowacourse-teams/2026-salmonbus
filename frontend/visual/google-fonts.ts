import type { Page } from "@playwright/test";

const GOOGLE_FONTS_STYLESHEET_PATTERN = /^https:\/\/fonts\.googleapis\.com\/css2\?/;
const GOOGLE_FONTS_ASSET_PATTERN = /^https:\/\/fonts\.gstatic\.com\//;
const STATIC_FONT_URL_MARKER = "https://fonts.gstatic.com/s/";
const DYNAMIC_FONT_URL_MARKER = "https://fonts.gstatic.com/l/font?";
const MAX_STATIC_STYLESHEET_ATTEMPTS = 12;

interface CachedFontAsset {
  body: Buffer;
  contentType: string;
}

const stylesheetCache = new Map<string, Promise<string>>();
const fontAssetCache = new Map<string, Promise<CachedFontAsset>>();

function isStaticGoogleFontsStylesheet(stylesheetText: string): boolean {
  return stylesheetText.includes(STATIC_FONT_URL_MARKER) && !stylesheetText.includes(DYNAMIC_FONT_URL_MARKER);
}

async function fetchPinnedStylesheet(requestUrl: string, userAgent: string): Promise<string> {
  const requiresStaticSubset = !new URL(requestUrl).searchParams.has("text");
  const maxAttempts = requiresStaticSubset ? MAX_STATIC_STYLESHEET_ATTEMPTS : 1;

  // Google Fonts는 text 파라미터가 없는 Noto Sans KR 요청에도 간헐적으로 /s/ 대신 /l/font? 동적 서브셋을 내려주며,
  // 두 경로의 WOFF2 바이트가 달라 안티앨리어싱 픽셀이 흔들립니다. 정적 /s/ 응답만 받아 고정합니다.
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const response = await fetch(requestUrl, {
      headers: userAgent.length > 0 ? { "user-agent": userAgent } : {},
      cache: "no-store",
    });
    if (!response.ok) {
      throw new Error(`Google Fonts 스타일시트 요청에 실패했습니다(${requestUrl}, 상태 코드 ${response.status}).`);
    }
    const stylesheetText = await response.text();
    if (!requiresStaticSubset || isStaticGoogleFontsStylesheet(stylesheetText)) {
      return stylesheetText;
    }
  }

  throw new Error(
    `Google Fonts에서 정적 글꼴(/s/) 스타일시트를 ${MAX_STATIC_STYLESHEET_ATTEMPTS}번 시도했지만 받지 못했습니다(${requestUrl}).`,
  );
}

function cachedStylesheetOf(requestUrl: string, userAgent: string): Promise<string> {
  const cacheKey = `${requestUrl}\0${userAgent}`;
  const existing = stylesheetCache.get(cacheKey);
  if (existing !== undefined) {
    return existing;
  }

  const pending = fetchPinnedStylesheet(requestUrl, userAgent).catch((error: unknown) => {
    stylesheetCache.delete(cacheKey);
    throw error;
  });
  stylesheetCache.set(cacheKey, pending);
  return pending;
}

async function fetchFontAsset(requestUrl: string): Promise<CachedFontAsset> {
  const response = await fetch(requestUrl);
  if (!response.ok) {
    throw new Error(`Google Fonts 글꼴 파일 요청에 실패했습니다(${requestUrl}, 상태 코드 ${response.status}).`);
  }
  const arrayBuffer = await response.arrayBuffer();
  return {
    body: Buffer.from(arrayBuffer),
    contentType: response.headers.get("content-type") ?? "font/woff2",
  };
}

function cachedFontAssetOf(requestUrl: string): Promise<CachedFontAsset> {
  const existing = fontAssetCache.get(requestUrl);
  if (existing !== undefined) {
    return existing;
  }

  const pending = fetchFontAsset(requestUrl).catch((error: unknown) => {
    fontAssetCache.delete(requestUrl);
    throw error;
  });
  fontAssetCache.set(requestUrl, pending);
  return pending;
}

export async function pinGoogleFonts(page: Page): Promise<void> {
  await page.route(GOOGLE_FONTS_STYLESHEET_PATTERN, async (route) => {
    const request = route.request();
    const requestUrl = request.url();
    const userAgent = request.headers()["user-agent"] ?? "";
    const stylesheetText = await cachedStylesheetOf(requestUrl, userAgent);
    await route.fulfill({
      status: 200,
      contentType: "text/css; charset=utf-8",
      headers: { "access-control-allow-origin": "*" },
      body: stylesheetText,
    });
  });

  await page.route(GOOGLE_FONTS_ASSET_PATTERN, async (route) => {
    const asset = await cachedFontAssetOf(route.request().url());
    await route.fulfill({
      status: 200,
      contentType: asset.contentType,
      headers: {
        "access-control-allow-origin": "*",
        "cache-control": "public, max-age=31536000",
      },
      body: asset.body,
    });
  });
}
