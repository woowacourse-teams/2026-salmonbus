import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import type { Page, TestType } from "@playwright/test";
import { storedFavorite } from "../e2e/fixtures/favorites";
import { routeId } from "../e2e/fixtures/mock-data";
import { expect, storedNotification, test } from "../e2e/fixtures/notifications";
import { openRouteSearch, routeSearchInput } from "../e2e/utils/route-select";
import { openBoard } from "../e2e/utils/verdict-board";
import type { ScreenBox, ScreenControl, ScreenDump } from "../scripts/screens-count/count";
import type { FavoriteTarget } from "../src/shared/api/favorites.types";
import type { Weekday } from "../src/shared/api/notifications.types";
import { pinGoogleFonts } from "./google-fonts";
import { screensOutputDirectoryOf } from "./screens-setup";

type ScreenFixtures = typeof test extends TestType<infer Fixtures, infer Worker> ? [Fixtures, Worker][0] : never;
type MockApiFixture = ScreenFixtures["api"];
type FavoritesFixture = ScreenFixtures["favorites"];
type WatchStop = MockApiFixture["data"]["watch"]["stops"][number];

const WORKDAY_WEEKDAYS: Weekday[] = ["MON", "TUE", "WED", "THU", "FRI"];
const APP_NOTIFICATION_CAPABILITIES = [
  "notification.requestPermission",
  "notification.getRegistration",
  "notification.takeOpened",
];
const DEVICE_TOKEN = "a1b2c3d4".repeat(8);

const outputDirectory = screensOutputDirectoryOf(process.env.SCREENS_NAME);

test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, reducedMotion: "reduce" });

test.beforeEach(async ({ page }) => {
  await pinGoogleFonts(page);
});

async function captureScreen(page: Page, screenName: string): Promise<void> {
  // E2E fixture가 시계를 멈춰 두므로 전환, media="print"로 지연 로드되는 Google Fonts(unicode-range),
  // 그리고 레이아웃 확정 뒤 ResizeObserver가 예약한 requestAnimationFrame까지 모두 끝나게 기다립니다.
  await page.clock.runFor(1500);
  try {
    await page.waitForFunction(
      () => {
        const fontLinks = [
          ...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"][href*="fonts.googleapis.com"]'),
        ];
        return fontLinks.length > 0 && fontLinks.every((link) => link.media === "all");
      },
      undefined,
      { timeout: 5_000 },
    );
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Google Fonts 스타일시트를 시간 안에 불러오지 못했습니다(${screenName}): ${reason}`, {
      cause: error,
    });
  }
  let fontTimeoutHandle: ReturnType<typeof setTimeout> | undefined;
  try {
    const loadFonts = page.evaluate(async () => {
      const pageText = document.body.innerText;
      await Promise.all([
        document.fonts.load('400 20px "Do Hyeon"', "연어버스"),
        ...[400, 500, 600, 700].map((weight) => document.fonts.load(`${weight} 16px "Noto Sans KR"`, pageText)),
      ]);
      await document.fonts.ready;
    });
    const fontTimeout = new Promise<never>((_, reject) => {
      fontTimeoutHandle = setTimeout(() => {
        reject(new Error("10초 안에 글꼴 로딩이 끝나지 않았습니다."));
      }, 10_000);
    });
    await Promise.race([loadFonts, fontTimeout]);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Google Fonts 글꼴을 불러오지 못했습니다(${screenName}): ${reason}`, { cause: error });
  } finally {
    clearTimeout(fontTimeoutHandle);
  }
  await page.waitForTimeout(150);
  await page.clock.runFor(200);
  await page.waitForTimeout(100);
  mkdirSync(outputDirectory, { recursive: true });
  await page.screenshot({ path: path.join(outputDirectory, `${screenName}.png`) });

  const dump: ScreenDump = await page.evaluate((): ScreenDump => {
    const isVisible = (element: Element): boolean => {
      const rect = element.getBoundingClientRect();
      const computedStyle = getComputedStyle(element);
      return (
        rect.width > 0 &&
        rect.height > 0 &&
        computedStyle.visibility !== "hidden" &&
        computedStyle.display !== "none" &&
        Number(computedStyle.opacity) > 0.05
      );
    };

    const controlOf = (element: Element): ScreenControl => {
      const rect = element.getBoundingClientRect();
      const computedStyle = getComputedStyle(element);
      const isNativeDisabled = "disabled" in element && element.disabled === true;
      return {
        tag: element.tagName.toLowerCase(),
        role: element.getAttribute("role"),
        text: (element.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 24),
        label: element.getAttribute("aria-label"),
        w: Math.round(rect.width),
        h: Math.round(rect.height),
        radius: computedStyle.borderRadius,
        fontSize: computedStyle.fontSize,
        fontWeight: computedStyle.fontWeight,
        lineHeight: computedStyle.lineHeight,
        bg: computedStyle.backgroundColor,
        color: computedStyle.color,
        border: `${computedStyle.borderTopWidth} ${computedStyle.borderTopStyle} ${computedStyle.borderTopColor}`,
        outline:
          computedStyle.outlineStyle === "none" ? "" : `${computedStyle.outlineWidth} ${computedStyle.outlineColor}`,
        padding: computedStyle.padding,
        shadow: computedStyle.boxShadow === "none" ? "" : computedStyle.boxShadow.slice(0, 60),
        disabled: isNativeDisabled || element.getAttribute("aria-disabled") === "true",
        cls: (element.getAttribute("class") ?? "").slice(0, 80),
      };
    };

    const controls = [
      ...document.querySelectorAll(
        "button, a[href], input, textarea, [role=dialog], dialog, [role=switch], [role=tab]",
      ),
    ]
      .filter(isVisible)
      .map(controlOf);

    const texts: Record<string, number> = {};
    const colors: Record<string, number> = {};
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!node.textContent || !node.textContent.trim()) continue;
      const parent = node.parentElement;
      if (!parent || !isVisible(parent)) continue;
      const computedStyle = getComputedStyle(parent);
      const typographyKey = `${computedStyle.fontSize}/${computedStyle.fontWeight}`;
      texts[typographyKey] = (texts[typographyKey] ?? 0) + 1;
      colors[computedStyle.color] = (colors[computedStyle.color] ?? 0) + 1;
    }

    const boxes: ScreenBox[] = [...document.querySelectorAll("body *")]
      .filter(isVisible)
      .map((element): ScreenBox | null => {
        const computedStyle = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        const hasBorder = computedStyle.borderTopStyle !== "none" && parseFloat(computedStyle.borderTopWidth) > 0;
        const hasOutline = computedStyle.outlineStyle !== "none" && parseFloat(computedStyle.outlineWidth) > 0;
        if (!(hasBorder || hasOutline || computedStyle.boxShadow !== "none") || rect.width < 120 || rect.height < 40) {
          return null;
        }
        return {
          tag: element.tagName.toLowerCase(),
          w: Math.round(rect.width),
          h: Math.round(rect.height),
          radius: computedStyle.borderRadius,
          bg: computedStyle.backgroundColor,
          border: hasBorder ? `${computedStyle.borderTopWidth} ${computedStyle.borderTopColor}` : "",
          outline: hasOutline ? `${computedStyle.outlineWidth} ${computedStyle.outlineColor}` : "",
          shadow: computedStyle.boxShadow === "none" ? "" : "y",
          padding: computedStyle.padding,
        };
      })
      .filter((box) => box !== null);

    const bodyStyle = getComputedStyle(document.body);
    return {
      fontFamily: bodyStyle.fontFamily,
      bodyBg: bodyStyle.backgroundColor,
      controls,
      texts,
      colors,
      boxes,
    };
  });

  writeFileSync(path.join(outputDirectory, `${screenName}.json`), JSON.stringify(dump, null, 1));
}

function targetOf(stop: WatchStop): FavoriteTarget {
  return { routeId, stopId: stop.stopId, direction: stop.direction };
}

function seedFavorites(
  api: MockApiFixture,
  favorites: FavoritesFixture,
  includeExtraGroup = true,
): { stop: WatchStop; target: FavoriteTarget } {
  const upStops = api.data.watch.stops.filter((stop) => stop.direction === "UP" && stop.boardingAllowed);
  const downStops = api.data.watch.stops.filter((stop) => stop.direction === "DOWN" && stop.boardingAllowed);
  const primaryStop = upStops[0];
  const secondaryStop = upStops[1] ?? downStops[0];
  const downwardStop = downStops[0];
  const defaultGroup = favorites.groups[0];

  if (!primaryStop || !secondaryStop || !downwardStop || !defaultGroup) {
    throw new Error("즐겨찾기 캡처에 필요한 기본 정류장 또는 그룹 데이터를 찾지 못했습니다.");
  }

  defaultGroup.favorites = [storedFavorite(targetOf(primaryStop), 2), storedFavorite(targetOf(secondaryStop), 3)];
  if (includeExtraGroup) {
    favorites.groups.push({
      id: "10000000-0000-4000-8000-000000000003",
      name: "통학",
      favorites: [storedFavorite(targetOf(downwardStop), 4)],
    });
  }
  return { stop: primaryStop, target: targetOf(primaryStop) };
}

async function setupInAppBridge(page: Page): Promise<void> {
  await page.addInitScript(
    ({ capabilities, token }) => {
      const dispatchReply = (type: string, payload: object) => {
        queueMicrotask(() => {
          window.dispatchEvent(new CustomEvent("salmon:bridge", { detail: { v: 1, type, payload } }));
        });
      };
      window.__SALMONBUS_APP__ = {
        appVersion: "1.0.0",
        capabilities,
      };
      window.ReactNativeWebView = {
        postMessage(rawMessage: string) {
          const message = JSON.parse(rawMessage) as { type: string; payload: { requestId: string } };
          if (message.type === "notification.requestPermission" || message.type === "notification.getRegistration") {
            dispatchReply("notification.registration", {
              requestId: message.payload.requestId,
              status: "granted",
              token,
              environment: "SANDBOX",
            });
          } else if (message.type === "notification.takeOpened") {
            dispatchReply("notification.opened", { requestId: message.payload.requestId, target: null });
          }
        },
      };
    },
    { capabilities: APP_NOTIFICATION_CAPABILITIES, token: DEVICE_TOKEN },
  );
}

test("01 home guest", async ({ page, auth }) => {
  auth.member = null;
  await page.goto("/");
  await captureScreen(page, "01-home-guest");
});

test("02 home member favorites", async ({ page, api, favorites }) => {
  seedFavorites(api, favorites);
  await page.goto("/");
  await captureScreen(page, "02-home-member-favorites");
});

test("03 route map", async ({ page }) => {
  await page.goto("/route-map");
  await captureScreen(page, "03-route-map");
});

test("04a favorites guest", async ({ page, auth }) => {
  auth.member = null;
  await page.goto("/favorites");
  await captureScreen(page, "04a-favorites-guest");
});

test("04b favorites empty", async ({ page }) => {
  await page.goto("/favorites");
  await captureScreen(page, "04b-favorites-empty");
});

test("04c favorites groups", async ({ page, api, favorites }) => {
  seedFavorites(api, favorites);
  await page.goto("/favorites");
  await captureScreen(page, "04c-favorites-groups");
});

test("05a favorite editor", async ({ page, api, favorites }) => {
  seedFavorites(api, favorites);
  await page.goto("/favorites");
  await page.getByRole("button", { name: "그룹과 즐겨찾기 순서 편집", exact: true }).click();
  await captureScreen(page, "05a-favorite-editor");
  const editor = page.getByRole("region", { name: "즐겨찾기 편집", exact: true });
  await editor.getByRole("button", { name: "그룹 이름 수정", exact: true }).click();
  await captureScreen(page, "05b-favorite-editor-rename");
});

test("05c group delete dialog", async ({ page, api, favorites }) => {
  seedFavorites(api, favorites);
  await page.goto("/favorites");
  await page.getByRole("button", { name: "그룹과 즐겨찾기 순서 편집", exact: true }).click();
  const editor = page.getByRole("region", { name: "즐겨찾기 편집", exact: true });
  await editor.getByRole("button", { name: "그룹 삭제", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "그룹을 삭제하시겠습니까?" })).toBeVisible();
  await captureScreen(page, "05c-group-delete-dialog");
});

test("05d favorite select dialog", async ({ page, api, favorites }) => {
  const { stop } = seedFavorites(api, favorites);
  const defaultGroup = favorites.groups[0];
  if (!defaultGroup) {
    throw new Error("기본 즐겨찾기 그룹을 찾지 못했습니다.");
  }
  defaultGroup.favorites = [];
  await page.goto(`/routes/${routeId}`);
  await page.getByRole("button", { name: `${stop.name} 즐겨찾기`, exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "저장할 그룹 선택" });
  await expect(dialog).toBeVisible();
  await captureScreen(page, "05d-favorite-group-select-dialog");
  await dialog.getByRole("button", { name: "새 그룹 만들기", exact: true }).click();
  await expect(dialog.getByRole("textbox", { name: "그룹 이름" })).toBeVisible();
  await captureScreen(page, "05e-favorite-new-group-form");
});

test("06a mypage guest", async ({ page, auth }) => {
  auth.member = null;
  await page.goto("/mypage");
  await captureScreen(page, "06a-mypage-guest");
});

test("06b mypage member", async ({ page, api, favorites }) => {
  seedFavorites(api, favorites);
  await page.goto("/mypage");
  await captureScreen(page, "06b-mypage-member");
});

test("06c mypage logout dialog", async ({ page }) => {
  await page.goto("/mypage");
  await page
    .getByRole("button", { name: /로그아웃/ })
    .first()
    .click();
  await expect(page.getByRole("dialog", { name: "로그아웃 하시겠어요?" })).toBeVisible();
  await captureScreen(page, "06c-mypage-logout-dialog");
});

test("06d mypage withdrawal dialog", async ({ page }) => {
  await page.goto("/mypage");
  await page.getByRole("button", { name: /탈퇴/ }).first().click();
  await expect(page.getByRole("dialog", { name: "정말 탈퇴하시겠어요?" })).toBeVisible();
  await captureScreen(page, "06d-mypage-withdrawal-dialog");
});

test("07 notifications in app", async ({ page, api, favorites, notifications }) => {
  const { stop, target } = seedFavorites(api, favorites, false);
  notifications.settings = [storedNotification(target, "07:30", WORKDAY_WEEKDAYS)];
  await setupInAppBridge(page);
  await page.goto("/favorites");
  await expect(page.getByRole("switch", { name: `${stop.name} 출발 알림` })).toBeVisible();
  await captureScreen(page, "07a-favorites-inapp-notification-row");
  await page.goto("/mypage");
  await captureScreen(page, "07c-mypage-inapp");
});

test("08 nickname", async ({ page }) => {
  await page.goto("/mypage/nickname");
  await captureScreen(page, "08a-nickname");
  await page.getByRole("textbox").first().fill("살");
  await captureScreen(page, "08b-nickname-typing");
});

test("09 login", async ({ page, auth }) => {
  auth.member = null;
  await page.goto("/login");
  await captureScreen(page, "09-login");
});

test("10a whats new", async ({ page }) => {
  await page.goto("/mypage/whats-new");
  await captureScreen(page, "10a-whats-new");
});

test("10b privacy", async ({ page }) => {
  await page.goto("/privacy");
  await captureScreen(page, "10b-privacy");
});

test("11 search", async ({ page }) => {
  await page.goto("/");
  await openRouteSearch(page);
  await captureScreen(page, "11a-search-initial");
  await routeSearchInput(page).fill("33");
  await captureScreen(page, "11b-search-results");
  await routeSearchInput(page).fill("9999");
  await captureScreen(page, "11c-search-no-results");
});

test("12a board", async ({ page }) => {
  await openBoard(page);
  await captureScreen(page, "12a-board");
  const stopButton = page
    .getByRole("region", { name: "판정보드 정류장 목록", exact: true })
    .locator("button[aria-expanded]")
    .nth(2);
  await stopButton.click();
  await captureScreen(page, "12b-board-stop-expanded");
});

test("12c board member star", async ({ page, api, favorites }) => {
  seedFavorites(api, favorites);
  await openBoard(page);
  await captureScreen(page, "12c-board-member");
});

test("12d board error", async ({ page, api }) => {
  api.mode.watch = { status: 503 };
  await page.goto(`/routes/${routeId}`);
  await expect(page.getByText("노선 정보를 불러오지 못했어요", { exact: true })).toBeVisible();
  await captureScreen(page, "12d-board-503");
});

test("12e board network error", async ({ page, api }) => {
  api.mode.watch = "network-error";
  await page.goto(`/routes/${routeId}`);
  await expect(page.getByText("노선 정보를 불러오지 못했어요", { exact: true })).toBeVisible();
  await captureScreen(page, "12e-board-network-error");
});

test("12f board out of service", async ({ page, api }) => {
  api.data.watch.vehicles = [];
  for (const stop of api.data.watch.stops) {
    stop.approachingVehicles = [];
  }
  await page.goto(`/routes/${routeId}`);
  await captureScreen(page, "12f-board-no-vehicles");
});

test("13 home routes error", async ({ page, api, auth }) => {
  auth.member = null;
  api.mode.routes = "network-error";
  await page.goto("/");
  await expect(page.getByText("지도를 불러오지 못했어요.", { exact: true })).toBeVisible();
  await captureScreen(page, "13a-home-routes-error");
  await page.goto("/search");
  await expect(page.getByRole("button", { name: "다시 시도하기", exact: true })).toBeVisible();
  await captureScreen(page, "13b-search-routes-error");
});

test("14 not found", async ({ page }) => {
  await page.goto("/no-such-page");
  await captureScreen(page, "14-not-found");
});

test("15 favorites error", async ({ page, favorites }) => {
  favorites.unavailable = true;
  await page.goto("/favorites");
  await expect(page.getByText("즐겨찾기를 불러오지 못했어요", { exact: true })).toBeVisible();
  await captureScreen(page, "15-favorites-unavailable");
});
