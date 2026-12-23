import type { Page } from "@playwright/test";
import type { StationArrivalsResponse } from "../src/shared/api/stationArrivals.types";
import { test, expect } from "./fixtures/api";
import { observedAt, routeId } from "./fixtures/mock-data";
import { createStationArrivalsData } from "./fixtures/station-arrivals";
import { openBoard, targetRow, targetStop } from "./utils/verdict-board";

test.use({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });

const now = Date.parse(observedAt) + 1_000;
const arrivalsPath = "/api/v2/stations/10011/arrivals";

function readyArrivals(): StationArrivalsResponse {
  const response = createStationArrivalsData(
    new URL(`${arrivalsPath}?routeId=${routeId}&referenceVersionId=1&stopSequence=11`, "https://example.test"),
    now,
  );
  response.status = "READY";
  const route = response.routes[0]!;
  route.status = "READY";
  // watch와 다른 순서·거리로 응답해 watch 목록 유지와 차량 ID별 시간 결합을 확인한다.
  route.arrivals = [
    { vehicleId: "bus-2", ordinal: 1 as const, remainingStops: 6, seconds: 240 },
    { vehicleId: "bus-1", ordinal: 2 as const, remainingStops: 2, seconds: 120 },
  ].map(({ seconds, ...vehicle }) => ({
    ...vehicle,
    eta: {
      status: "AVAILABLE",
      reason: null,
      resolution: "SECONDS",
      estimateBaseAt: new Date(now).toISOString(),
      baseKind: "RECEIVED_AT_APPROXIMATION",
      expectedArrivalAt: new Date(now + seconds * 1_000).toISOString(),
      remainingSeconds: seconds,
    },
    // 현재 잔여석은 도착 시 좌석 예측을 대체하지 않는다.
    currentSeat: { kind: "EXACT", remaining: 28, reason: null },
    congestionCode: null,
    vehicleTypeCode: null,
    taglessSupported: null,
  }));
  return response;
}

test("펼친 목록은 watch 순서·거리·좌석을 유지하고 같은 차량의 ETA 시간만 붙인다", async ({ page, api }) => {
  api.data.arrivals = readyArrivals();
  const stop = api.data.watch.stops.find((stop) => stop.sequence === 11)!;
  stop.approachingVehicles.push({
    vehicleId: "watch-only",
    remainingStops: 10,
    forecast: { status: "AVAILABLE", seatAvailableProbability: 0.8, expectedSeats: 3 },
  });
  await openBoard(page);
  expect(api.requests.arrivals).toBe(0);
  await targetStop(page, "UP").click();
  await expect(targetRow(page, "UP").getByRole("listitem")).toHaveText([
    /2분 남음\s*3정류장 전\s*도착 시 5석 예상해요/,
    /4분 남음\s*7정류장 전\s*도착 시 2석 예상해요/,
    /10정류장 전\s*도착 시 3석 예상해요/,
  ]);
  expect(api.arrivalRequests).toHaveLength(1);
  expect(api.arrivalRequests[0]!.pathname).toBe(arrivalsPath);
  expect(Object.fromEntries(api.arrivalRequests[0]!.searchParams)).toEqual({
    routeId,
    referenceVersionId: "1",
    stopSequence: "11",
  });
});

test("40초 권장 시각에 재조회하고 닫으면 폴링을 멈춘다", async ({ page, api }) => {
  await openBoard(page);
  const stop = targetStop(page, "UP");
  await stop.click();
  await expect(targetRow(page, "UP").getByRole("listitem")).toHaveCount(2);
  await expect(targetRow(page, "UP").getByText("2분 남음", { exact: true })).toBeVisible();
  expect(api.requests.arrivals).toBe(1);
  await page.clock.fastForward(39_000);
  expect(api.requests.arrivals).toBe(1);
  await page.clock.fastForward(1_100);
  await expect.poll(() => api.requests.arrivals).toBe(2);
  await stop.click();
  await expect(stop).toHaveAttribute("aria-expanded", "false");
  await page.clock.fastForward(40_000);
  expect(api.requests.arrivals).toBe(2);

  await test.step("펼친 상세 영역을 눌러도 접힌다", async () => {
    await stop.click();
    await expect(stop).toHaveAttribute("aria-expanded", "true");
    await targetRow(page, "UP").getByRole("listitem").first().click();
    await expect(stop).toHaveAttribute("aria-expanded", "false");
  });
});

test("최초 수집 중에도 좌석을 유지하고 권장 시각 뒤 시간만 보탠다", async ({ page, api }) => {
  const collecting = readyArrivals();
  Object.assign(collecting, {
    generatedAt: new Date(now + 880).toISOString(),
    status: "UNAVAILABLE",
    reason: "NOT_COLLECTED",
    snapshot: null,
    routes: [],
  });
  collecting.refresh = {
    status: "RUNNING",
    reason: "COLLECTING",
    suggestedRefreshAt: new Date(now + 880 + 2_000).toISOString(),
  };
  api.data.arrivals = collecting;
  await openBoard(page);
  await page.clock.fastForward(880);
  const arrivalResponse = page.waitForResponse((response) => new URL(response.url()).pathname === arrivalsPath);
  await targetStop(page, "UP").click();
  await (await arrivalResponse).finished();
  await page.clock.runFor(1);
  await expect(targetRow(page, "UP").getByRole("listitem")).toHaveText([
    /3정류장 전\s*도착 시 5석 예상해요/,
    /7정류장 전\s*도착 시 2석 예상해요/,
  ]);
  api.data.arrivals = readyArrivals();
  await page.clock.fastForward(1_900);
  expect(api.requests.arrivals).toBe(1);
  await page.clock.fastForward(200);
  await expect(targetRow(page, "UP").getByText("2분 남음", { exact: true })).toBeVisible();
  expect(api.requests.arrivals).toBe(2);
});

test("도착 조회가 404로 멈춘 정류장을 닫았다가 다시 열면 다시 요청한다", async ({ page }) => {
  let requests = 0;
  await page.route(
    (url) => url.pathname === arrivalsPath,
    (route) => {
      requests += 1;
      return route.fulfill({
        status: 404,
        json: { code: "ROUTE_NOT_FOUND", message: "ROUTE_NOT_FOUND", requestId: "arrivals-e2e" },
        headers: { "Cache-Control": "no-store" },
      });
    },
  );
  await openBoard(page);
  const stop = targetStop(page, "UP");
  const failed = page.waitForResponse((response) => new URL(response.url()).pathname === arrivalsPath);
  await stop.click();
  await (await failed).finished();
  await page.clock.runFor(1);
  expect(requests).toBe(1);

  await test.step("펼쳐 둔 동안에는 화면에 돌아와도 다시 요청하지 않는다", async () => {
    await page.evaluate(() => {
      document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
      window.dispatchEvent(new Event("focus"));
    });
    await page.clock.fastForward(1_000);
    expect(requests).toBe(1);
  });

  await stop.click();
  await expect(stop).toHaveAttribute("aria-expanded", "false");
  await stop.click();
  await expect.poll(() => requests).toBe(2);
});

test("다른 정류장을 봤다가 돌아오면 응답을 기다리는 동안에도 직전 도착 정보를 먼저 보여 준다", async ({ page }) => {
  let hold = false;
  let held = 0;
  let release!: () => void;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    (url) => url.pathname === arrivalsPath,
    async (route) => {
      if (hold) {
        held += 1;
        await released;
      }
      await route.fallback();
    },
  );
  await openBoard(page);
  const stop = targetStop(page, "UP");
  const eta = targetRow(page, "UP").getByText("2분 남음", { exact: true });
  await stop.click();
  await expect(eta).toBeVisible();

  const otherStop = page
    .getByRole("region", { name: "판정보드 정류장 목록", exact: true })
    .getByRole("button", { name: /^상행 정류장 2/ })
    .and(page.locator("button[aria-expanded]"));
  await otherStop.click();
  await expect(otherStop).toHaveAttribute("aria-expanded", "true");
  await expect(stop).toHaveAttribute("aria-expanded", "false");

  hold = true;
  try {
    await stop.click();
    await expect.poll(() => held).toBe(1);
    await expect(eta).toBeVisible();
  } finally {
    release();
  }
});

test("연결이 끊겼다가 돌아오면 권장 시각을 기다리지 않고 도착 정보를 다시 조회한다", async ({ page, api }) => {
  await openBoard(page);
  await targetStop(page, "UP").click();
  await expect(targetRow(page, "UP").getByText("2분 남음", { exact: true })).toBeVisible();
  expect(api.requests.arrivals).toBe(1);

  await page.evaluate(() => {
    window.dispatchEvent(new Event("offline"));
    window.dispatchEvent(new Event("online"));
  });
  await expect.poll(() => api.requests.arrivals).toBe(2);
});

test("판본 충돌로 지운 도착 시간은 다시 고른 뒤 조회에 실패해도 보이지 않는다", async ({ page }) => {
  let requests = 0;
  let response: "success" | "conflict" | "network-error" = "success";
  await page.route(
    (url) => url.pathname === arrivalsPath,
    async (route) => {
      requests += 1;
      if (response === "network-error") return route.abort("failed");
      if (response === "success") return route.fallback();
      return route.fulfill({
        status: 409,
        json: { code: "REFERENCE_VERSION_CONFLICT", message: "REFERENCE_VERSION_CONFLICT", requestId: "arrivals-e2e" },
        headers: { "Cache-Control": "no-store" },
      });
    },
  );
  await openBoard(page);
  const stop = targetStop(page, "UP");
  const eta = targetRow(page, "UP").getByText(/분 남음/);
  await stop.click();
  await expect(eta).toHaveCount(2);

  response = "conflict";
  await page.clock.fastForward(41_000);
  await expect(eta).toHaveCount(0);
  expect(requests).toBe(2);

  await stop.click();
  await expect(stop).toHaveAttribute("aria-expanded", "false");
  response = "network-error";
  const failed = page.waitForEvent("requestfailed", (request) => new URL(request.url()).pathname === arrivalsPath);
  await stop.click();
  await failed;
  await page.clock.runFor(1);
  await expect(targetRow(page, "UP").getByRole("listitem")).toHaveCount(2);
  await expect(eta).toHaveCount(0);
});

test("화면이 숨은 동안 판본 충돌로 끝난 도착 조회는 돌아오면 다시 요청한다", async ({ page }) => {
  let requests = 0;
  let release!: () => void;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    (url) => url.pathname === arrivalsPath,
    async (route) => {
      requests += 1;
      if (requests > 1) return route.fallback();
      await released;
      return route.fulfill({
        status: 409,
        json: { code: "REFERENCE_VERSION_CONFLICT", message: "REFERENCE_VERSION_CONFLICT", requestId: "arrivals-e2e" },
        headers: { "Cache-Control": "no-store" },
      });
    },
  );
  const setVisibility = (state: DocumentVisibilityState) =>
    page.evaluate((visibilityState) => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibilityState });
      document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
    }, state);
  await openBoard(page);
  await targetStop(page, "UP").click();
  await expect.poll(() => requests).toBe(1);

  const conflicted = page.waitForResponse((response) => new URL(response.url()).pathname === arrivalsPath);
  await setVisibility("hidden");
  release();
  await (await conflicted).finished();
  await page.clock.runFor(1);
  await setVisibility("visible");

  await expect(targetRow(page, "UP").getByText("2분 남음", { exact: true })).toBeVisible();
  expect(requests).toBe(2);
});

// 새로고침 없이 같은 정류장으로 돌아와 이전 방문의 조회 캐시를 유지한다.
async function reenterBoard(page: Page) {
  await page.evaluate(() => {
    history.pushState({}, "", "/");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect(targetStop(page, "UP")).toHaveCount(0);
  await page.evaluate(() => history.back());
}

test("DISABLED를 받으면 정류장을 바꿔도 행동 안내를 요청하지 않고 보드에 다시 들어오면 조회한다", async ({ page }) => {
  let requests = 0;
  const guidance = "지금 나가면 탈 수 있어요";
  await page.route("**/salmon-action*", (route) => {
    requests += 1;
    return route.fulfill({
      headers: { "Cache-Control": "no-store" },
      json: requests === 2 ? { kind: "DISABLED" } : { kind: "DECIDED", guidance },
    });
  });
  await openBoard(page);
  const stop = targetStop(page, "UP");
  const line = page.getByText(guidance, { exact: true });
  await stop.click();
  await expect(line).toBeVisible();
  await page.clock.fastForward(60_000);
  await expect(line).toHaveCount(0);
  expect(requests).toBe(2);

  const otherStop = page
    .getByRole("region", { name: "판정보드 정류장 목록", exact: true })
    .getByRole("button", { name: /^상행 정류장 2/ })
    .and(page.locator("button[aria-expanded]"));
  await otherStop.click();
  await expect(otherStop).toHaveAttribute("aria-expanded", "true");
  await stop.click();
  await expect(stop).toHaveAttribute("aria-expanded", "true");
  expect(requests).toBe(2);

  await reenterBoard(page);
  await expect(line).toBeVisible();
  expect(requests).toBe(3);
});

test("DISABLED가 캐시에 남은 채 보드에 다시 들어와 첫 조회가 503이면 60초 뒤 행동 안내를 다시 조회한다", async ({
  page,
}) => {
  const path = "**/salmon-action*";
  const guidance = "지금 나가면 탈 수 있어요";
  let requests = 0;
  await page.route(path, (route) => {
    requests += 1;
    const headers = { "Cache-Control": "no-store" };
    if (requests === 1) return route.fulfill({ headers, json: { kind: "DISABLED" } });
    if (requests === 2) {
      return route.fulfill({
        status: 503,
        headers,
        json: { code: "SERVICE_UNAVAILABLE", message: "일시적인 서버 장애", requestId: "action-e2e" },
      });
    }
    return route.fulfill({ headers, json: { kind: "DECIDED", guidance } });
  });

  await openBoard(page);
  const disabled = page.waitForResponse(path);
  await targetStop(page, "UP").click();
  await (await disabled).finished();
  await page.clock.runFor(1);

  const firstAfterReturn = page.waitForResponse(path);
  await reenterBoard(page);
  const response = await firstAfterReturn;
  expect(response.status()).toBe(503);
  await response.finished();
  await page.clock.runFor(1);

  await page.clock.fastForward(59_000);
  expect(requests).toBe(2);
  await page.clock.fastForward(1_000);
  await expect(page.getByText(guidance, { exact: true })).toBeVisible();
  expect(requests).toBe(3);
});

test("시간이 지나 다시 고른 정류장은 새 응답이 오기 전까지 이전 행동 안내를 보여 주지 않는다", async ({ page }) => {
  let requests = 0;
  let held: Promise<void> | null = null;
  let release!: () => void;
  await page.route("**/salmon-action*", async (route) => {
    requests += 1;
    await held;
    return route.fulfill({ json: { kind: "DECIDED", guidance: "지금 나가면 탈 수 있어요" } });
  });
  await openBoard(page);
  const stop = targetStop(page, "UP");
  const guidance = page.getByText("지금 나가면 탈 수 있어요", { exact: true });
  await stop.click();
  await expect(guidance).toBeVisible();
  await stop.click();
  await expect(guidance).toHaveCount(0);
  await page.clock.fastForward(120_000);

  held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const before = requests;
  try {
    await stop.click();
    await expect.poll(() => requests).toBeGreaterThan(before);
    await expect(stop).toHaveAttribute("aria-expanded", "true");
    await expect(guidance).toHaveCount(0);
  } finally {
    release();
  }
  await expect(guidance).toBeVisible();
});
