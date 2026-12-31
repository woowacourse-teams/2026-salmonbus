import type { Page } from "@playwright/test";
import { apiPaths, pollIntervalMs, routeId, targetStopNames } from "./fixtures/mock-data";
import { test, expect } from "./fixtures/api";
import { selectRoute } from "./utils/route-select";
import { openBoard, targetRow, targetStop } from "./utils/verdict-board";

declare global {
  interface Window {
    stopRowObservers: Set<ResizeObserver>;
  }
}

test.use({
  viewport: { width: 390, height: 844 },
  reducedMotion: "reduce",
});

test("운행 정보는 기본으로 접혀 있고 펼치면 최신 배차간격을 보여 준다", async ({ page, api }) => {
  await openBoard(page);
  const toggle = page.getByRole("button", { name: "운행 정보", exact: true });
  const hours = page.getByText("05:00–23:00", { exact: true });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(hours).toBeHidden();

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(hours).toBeVisible();
  await expect(page.getByText("3대 운행 중", { exact: true })).toBeVisible();
  const summary = page.getByRole("definition").filter({ hasText: "15~25분" });
  await expect(summary).toBeVisible();

  api.data.watch.route.headways = { weekday: null, saturday: null, sunday: null, holiday: null };
  const refreshed = page.waitForResponse(apiPaths.watch);
  await page.clock.fastForward(pollIntervalMs);
  await (await refreshed).finished();
  await expect(page.getByText("정보 준비 중", { exact: true })).toBeVisible();
  await expect(page.getByText("15~25분", { exact: true })).toHaveCount(0);

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(hours).toBeHidden();
});

test("화면을 켜 둔 채 한국 시간 자정을 넘기면 새 응답 없이도 오늘의 배차간격으로 바뀐다", async ({ page, api }) => {
  await page.clock.setSystemTime(new Date("2026-10-30T23:59:30+09:00"));
  await openBoard(page);
  await page.getByRole("button", { name: "운행 정보", exact: true }).click();
  await expect(page.getByText("15~25분", { exact: true })).toBeVisible();

  api.mode.watch = "network-error";
  await page.clock.runFor(60_000);
  await expect(page.getByText("20~30분", { exact: true })).toBeVisible();
});

test("판정 보드 최초 조회 실패는 운행 없음이나 예측 없음과 구분된다", async ({ page, api }) => {
  api.mode.watch = "network-error";
  await page.goto("/");
  await selectRoute(page);

  await expect(page.getByText("노선 정보를 불러오지 못했어요", { exact: true })).toBeVisible();
  await expect(page.locator("button[aria-expanded]")).toHaveCount(0);
  await expect(page.getByText(/도착 시 .*석 예상해요/)).toHaveCount(0);
  await expect(page.getByText("현재는 운행시간이 아닙니다", { exact: true })).not.toBeVisible();
  await expect(page.getByText("지금 오는 차량이 없어요", { exact: true })).not.toBeVisible();
  await expect(page.getByText("현재 예측할 수 있는 차량이 없습니다", { exact: true })).not.toBeVisible();
});

test("판정 보드 최초 조회가 503이면 Retry-After 뒤 다시 불러와 판정 보드를 보여 준다", async ({ page, api }) => {
  api.mode.watch = { status: 503, retryAfterSeconds: 30 };
  await page.goto("/");
  await selectRoute(page);
  const sheet = page.getByRole("region", { name: "판정보드", exact: true });
  await expect(sheet).toHaveAttribute("data-snap", "expanded");
  await expect(sheet.getByRole("img", { name: "연어 버스 로고" })).toBeVisible();
  await expect(sheet.getByRole("alert")).toHaveText("노선 정보를 불러오지 못했어요");
  await expect(sheet.getByText("잠시 후 자동으로 다시 불러와요.", { exact: true })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "다시 시도하기", exact: true })).toBeInViewport({ ratio: 1 });

  api.mode.watch = "success";
  const retried = page.waitForResponse(
    (response) => new URL(response.url()).pathname === apiPaths.watch && response.status() === 200,
  );
  // Retry-After를 읽지 못하면 60초 뒤에 다시 불러오므로 30초 안에는 응답이 오지 않는다.
  await page.clock.fastForward(30_000);
  await retried;

  await expect(page.getByRole("heading", { name: "3330", exact: true })).toBeVisible();
  await expect(page.getByText("노선 정보를 불러오지 못했어요", { exact: true })).toBeHidden();
  expect(api.requests.watch).toBe(2);
});

test("판정보드 재시도 중에는 중복 요청을 막고 성공하면 같은 노선을 표시한다", async ({ page, api }) => {
  api.mode.watch = "network-error";
  await page.goto("/");
  await selectRoute(page);
  await expect(page.getByText("노선 정보를 불러오지 못했어요", { exact: true })).toBeVisible();
  const failedUrl = page.url();
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(`**${apiPaths.watch}*`, async (route) => {
    await pending;
    await route.fallback();
  });
  try {
    await page.getByRole("button", { name: "다시 시도하기", exact: true }).click();
    await expect(page.getByRole("button", { name: "불러오는 중…", exact: true })).toBeDisabled();
    expect(page.url()).toBe(failedUrl);
    api.mode.watch = "success";
  } finally {
    release();
  }
  await expect(page.getByRole("heading", { name: "3330", exact: true })).toBeVisible();
  expect(page.url()).toBe(failedUrl);
  expect(api.requests.watch).toBe(2);
});

test("자동 재시도 안내는 실제 예약이 있을 때만 표시하고 숨은 화면에서는 예약을 취소한다", async ({ page, api }) => {
  api.mode.watch = { status: 503, retryAfterSeconds: 30 };
  await page.goto("/");
  await selectRoute(page);
  const notice = page.getByText("잠시 후 자동으로 다시 불러와요.", { exact: true });
  await expect(notice).toBeVisible();

  await setVisibility(page, "hidden");
  await expect(notice).toHaveCount(0);
  const requests = api.requests.watch;
  await page.clock.fastForward(60_000);
  expect(api.requests.watch).toBe(requests);

  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(`**${apiPaths.watch}*`, async (route) => {
    await pending;
    await route.fallback();
  });
  try {
    await setVisibility(page, "visible");
    await expect(page.getByRole("button", { name: "불러오는 중…", exact: true })).toBeDisabled();
    await expect(notice).toHaveCount(0);
  } finally {
    release();
  }
  await expect(notice).toBeVisible();
  await page.route(`**${apiPaths.watch}*`, (route) =>
    route.fulfill({
      status: 404,
      json: { code: "ROUTE_NOT_FOUND", message: "노선을 찾지 못했어요", requestId: "retry-stopped" },
    }),
  );
  await page.getByRole("button", { name: "다시 시도하기", exact: true }).click();
  await expect(notice).toHaveCount(0);
  await expect(page.getByRole("button", { name: "다시 시도하기", exact: true })).toBeEnabled();
});

test("화면을 켜 둔 채 연결이 돌아오면 다음 폴링을 기다리지 않고 판정 보드를 다시 불러온다", async ({ page, api }) => {
  await openBoard(page);
  const stop = targetStop(page, "UP");
  await stop.scrollIntoViewIfNeeded();
  await stop.click();

  const arrivals = targetRow(page, "UP").getByRole("listitem");
  await expect(arrivals).toHaveText([
    /(?:\d+분 남음|1분 이내)\s*3정류장 전\s*도착 시 5석 예상해요/,
    /(?:\d+분 남음|1분 이내)\s*7정류장 전\s*도착 시 2석 예상해요/,
  ]);

  // 오프라인 요청이 mock까지 와도 실패하도록 응답도 실패로 맞춘다.
  await page.context().setOffline(true);
  api.mode.watch = "network-error";
  api.mode.arrivals = "network-error";
  const pollFailed = page.waitForEvent(
    "requestfailed",
    (request) => new URL(request.url()).pathname === apiPaths.watch,
  );
  await page.clock.fastForward(pollIntervalMs);
  await pollFailed;
  await page.clock.runFor(1_000);

  // 갱신이 실패해도 펼친 목록과 마지막 예측은 그대로 남는다.
  await expect(stop).toHaveAttribute("aria-expanded", "true");
  await expect(arrivals).toHaveText([/3정류장 전\s*도착 시 5석 예상해요/, /7정류장 전\s*도착 시 2석 예상해요/]);
  await expect(page.getByRole("heading", { name: "3330", exact: true })).toBeVisible();

  const stopData = api.data.watch.stops.find((stop) => stop.name === targetStopNames.UP);
  if (stopData === undefined) throw new Error("상행 목표 정류장 fixture가 필요합니다");
  stopData.approachingVehicles = [
    {
      vehicleId: "bus-1",
      remainingStops: 2,
      forecast: { status: "AVAILABLE", seatAvailableProbability: 0.9, expectedSeats: 9 },
    },
  ];
  api.mode.watch = "success";

  // 시계가 멈춰 있어서 60초 뒤 예약 요청은 실행될 수 없다. 여기서 오는 응답은 online이 시작한 요청이다.
  const refilled = page.waitForResponse(
    (response) => new URL(response.url()).pathname === apiPaths.watch && response.status() === 200,
  );
  await page.context().setOffline(false);
  await refilled;

  // ETA가 복구되지 않아도 watch의 거리와 좌석은 먼저 갱신한다.
  await expect(arrivals).toHaveText([/2정류장 전\s*도착 시 9석 예상해요/]);
  api.mode.arrivals = "success";
  await targetStop(page, "UP").click();
  await targetStop(page, "UP").click();
  await expect(arrivals).toHaveText([/(?:\d+분 남음|1분 이내)\s*2정류장 전\s*도착 시 9석 예상해요/]);
});

test("화면이 숨은 동안에는 연결이 돌아와도 요청하지 않고 다시 보일 때 한 번만 불러온다", async ({ page }) => {
  await openBoard(page);
  await setVisibility(page, "hidden");
  await page.context().setOffline(true);

  // 페이지가 요청을 보내는 순간에 세므로, 화면 복귀 요청이 앞 요청을 취소해도 횟수에 남는다.
  const issuedRequests: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path === apiPaths.watch) issuedRequests.push(path);
  });

  // 리스너를 먼저 붙여 두어야 online 이벤트를 놓치지 않는다. 객체로 감싸 Promise를 기다리지 않고 핸들만 받는다.
  const onlineListener = await page.evaluateHandle(() => ({
    delivered: new Promise<void>((resolve) => window.addEventListener("online", () => resolve(), { once: true })),
  }));
  await page.context().setOffline(false);
  await onlineListener.evaluate((listener) => listener.delivered);

  const reloaded = page.waitForResponse(
    (response) => new URL(response.url()).pathname === apiPaths.watch && response.status() === 200,
  );
  await setVisibility(page, "visible");
  await reloaded;

  expect(issuedRequests).toHaveLength(1);
});

// Playwright는 탭 숨김을 직접 지원하지 않아서, 훅이 읽는 값을 덮어쓰고 이벤트를 보낸다.
async function setVisibility(page: Page, visibility: DocumentVisibilityState) {
  await page.evaluate((state) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
  }, visibility);
}

function busMarkerAt(page: Page, stopName: string) {
  return page
    .getByRole("region", { name: "판정보드 정류장 목록", exact: true })
    .getByRole("button", { name: new RegExp(`^${stopName} 정류장,`) });
}

// 픽스처가 시계를 멈춰 두어서, 마커 위치를 재는 타이머가 돌도록 시계를 조금 진행한다.
async function settleMarkers(page: Page) {
  await page.clock.runFor(100);
}

test("판의 만료 시각이 지나면 차량 마커와 좌석 예측을 숨기고, 새 관측을 받으면 다시 표시한다", async ({
  page,
  api,
}) => {
  await openBoard(page);
  const stop = targetStop(page, "UP");
  await stop.scrollIntoViewIfNeeded();
  await stop.click();
  await settleMarkers(page);
  const row = targetRow(page, "UP");
  const arrivals = row.getByRole("listitem");
  const sheetNotice = page
    .getByRole("region", { name: "판정보드", exact: true })
    .getByRole("status")
    .filter({ hasText: "새 정보를 불러오지 못했어요" });
  await expect(busMarkerAt(page, "상행 정류장 8")).toBeVisible();
  await expect(arrivals).toHaveText([
    /(?:\d+분 남음|1분 이내)\s*3정류장 전\s*도착 시 5석 예상해요/,
    /(?:\d+분 남음|1분 이내)\s*7정류장 전\s*도착 시 2석 예상해요/,
  ]);
  await expect(sheetNotice).toHaveCount(0);

  // 갱신이 계속 실패해서 마지막으로 받은 응답의 staleAt을 넘긴다.
  // 다음 폴링 타이머는 실패한 /watch 처리가 끝난 뒤에 걸린다. 그 전에 복구 시계를 밀면 그 타이머를 당기지 못한다.
  const watchFailed = page.waitForEvent(
    "requestfailed",
    (request) => new URL(request.url()).pathname === apiPaths.watch,
  );
  api.mode.watch = "network-error";
  const now = await page.evaluate(() => Date.now());
  await page.clock.fastForward(Date.parse(api.data.watch.staleAt) - now + 1_000);
  await watchFailed;
  await page.clock.runFor(1);
  await settleMarkers(page);

  await expect(busMarkerAt(page, "상행 정류장 8")).toHaveCount(0);
  await expect(stop).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByText(/도착 시 .*석 예상해요/)).toHaveCount(0);
  await expect(arrivals).toHaveCount(0);
  await expect(row.getByText("새 정보가 오면 좌석 예측을 다시 보여드려요", { exact: true })).toBeVisible();
  await expect(sheetNotice).toHaveText("새 정보를 불러오지 못했어요 · 08:00 기준");

  const ring = row.locator("[data-timeline-sequence]");
  await expect(ring).toHaveCount(1);
  const expiredRing = await ring.evaluate((element) => {
    const ringStyle = getComputedStyle(element);
    const arrow = element.querySelector("svg");
    const arrowStyle = arrow === null ? null : getComputedStyle(arrow);
    return {
      ringBorderColor: ringStyle.borderColor,
      ringBackgroundColor: ringStyle.backgroundColor,
      arrowColor: arrowStyle?.color ?? null,
    };
  });
  expect(expiredRing).toEqual({
    ringBorderColor: "rgb(170, 178, 188)",
    ringBackgroundColor: "rgb(237, 237, 235)",
    arrowColor: "rgb(170, 178, 188)",
  });

  await stop.click();
  await expect(stop).toHaveAttribute("aria-expanded", "false");
  await expect(row.getByText("정보가 오래됐어요", { exact: true })).toBeVisible();
  const recoveryStepMs = 5_000;
  await page.clock.fastForward(pollIntervalMs - recoveryStepMs);
  const arrivalsReloaded = page.waitForResponse(
    (response) => new URL(response.url()).pathname.endsWith("/arrivals") && response.status() === 200,
  );
  await stop.click();
  await expect(stop).toHaveAttribute("aria-expanded", "true");
  await (await arrivalsReloaded).finished();

  // 만료 기록은 이전 관측에만 남으므로 새 관측의 차량은 다시 보여야 한다.
  const bus = api.data.watch.vehicles.find((vehicle) => vehicle.vehicleId === "bus-1");
  if (bus === undefined) throw new Error("bus-1 차량 fixture가 필요합니다");
  Object.assign(bus, { currentStopSequence: 9, stopId: "1009", stopName: "상행 정류장 9" });
  api.data.watch.observedAt = "2026-09-16T08:05:00+09:00";
  api.data.watch.staleAt = "2026-09-16T08:10:00+09:00";
  api.mode.watch = "success";
  const recovered = page.waitForResponse(
    (response) => new URL(response.url()).pathname === apiPaths.watch && response.status() === 200,
  );
  await page.clock.fastForward(recoveryStepMs);
  await recovered;
  await settleMarkers(page);

  await expect(busMarkerAt(page, "상행 정류장 9")).toBeVisible();
  await expect(stop).toHaveAttribute("aria-expanded", "true");
  await expect(arrivals).toHaveText([
    /(?:\d+분 남음|1분 이내)\s*3정류장 전\s*도착 시 5석 예상해요/,
    /(?:\d+분 남음|1분 이내)\s*7정류장 전\s*도착 시 2석 예상해요/,
  ]);
  await expect(page.getByText("새 정보가 오면 좌석 예측을 다시 보여드려요", { exact: true })).toHaveCount(0);
  await expect(sheetNotice).toHaveCount(0);
});

test("운행 시간인데 도는 차량이 없으면 지도와 정류장 목록을 유지하고 시트에 안내한다", async ({ page, api }) => {
  api.data.watch.vehiclesInService = 0;
  api.data.watch.vehicles = [];
  await openBoard(page);

  await expect(page.getByRole("region", { name: "노선 지도", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "판정보드 정류장 목록", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "판정보드", exact: true }).getByRole("status")).toHaveText(
    "지금 오는 차량이 없어요",
  );
  await expect(page.getByText("현재는 운행시간이 아닙니다", { exact: true })).not.toBeVisible();
});

test("판정 보드에 다시 들어오면 응답을 기다리는 동안에도 직전 내용을 먼저 보여 준다", async ({ page }) => {
  let hold = false;
  let held = 0;
  let release!: () => void;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    (url) => url.pathname.endsWith("/watch"),
    async (route) => {
      if (hold) {
        held += 1;
        await released;
      }
      await route.fallback();
    },
  );
  await openBoard(page);
  await expect(targetStop(page, "UP")).toBeVisible();

  await page.evaluate(() => {
    history.pushState({}, "", "/");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect(targetStop(page, "UP")).toHaveCount(0);

  hold = true;
  try {
    await page.evaluate(() => history.back());
    await expect.poll(() => held).toBeGreaterThan(0);
    await expect(targetStop(page, "UP")).toBeVisible();
  } finally {
    release();
  }
});

test("만료된 응답으로 다시 들어오면 새 응답을 기다리는 동안 실패가 아니라 불러오는 중이라고 알린다", async ({
  page,
  api,
}) => {
  const receivedAt = await page.evaluate(() => Date.now());
  api.data.watch.staleAt = new Date(receivedAt + 60_000).toISOString();
  let hold = false;
  let held = 0;
  let release!: () => void;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    (url) => url.pathname === apiPaths.watch,
    async (route) => {
      if (hold) {
        held += 1;
        await released;
      }
      await route.fallback();
    },
  );
  await openBoard(page);
  await page.evaluate(() => {
    history.pushState({}, "", "/");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect(targetStop(page, "UP")).toHaveCount(0);
  await page.clock.fastForward(61_000);

  hold = true;
  try {
    await page.evaluate(() => history.back());
    await expect.poll(() => held).toBeGreaterThan(0);
    await expect(targetStop(page, "UP")).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "불러오는 중이에요" })).toBeVisible();
    await expect(page.getByText(/새 정보를 불러오지 못했어요/)).toHaveCount(0);
  } finally {
    release();
  }
});

test("오프라인으로 앱을 켰어도 연결이 돌아오면 재시도 시각을 기다리지 않고 바로 조회한다", async ({ page, api }) => {
  await page.addInitScript(() => {
    let onLine = false;
    window.addEventListener("online", () => {
      onLine = true;
    });
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => onLine });
  });
  api.mode.watch = "network-error";
  await page.goto(`/routes/${routeId}`);
  await expect(page.getByText("노선 정보를 불러오지 못했어요", { exact: true })).toBeVisible();

  api.mode.watch = "success";
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(targetStop(page, "UP")).toBeVisible();
});

test("정류장이 그대로인 응답에는 위치 관찰을 새로 시작하지 않고, 정류장을 펼치면 버스 표시를 행에 맞춰 옮긴다", async ({
  page,
  api,
}) => {
  await page.addInitScript(() => {
    window.stopRowObservers = new Set();
    window.ResizeObserver = class extends window.ResizeObserver {
      override observe(target: Element, options?: ResizeObserverOptions) {
        super.observe(target, options);
        if (target.matches("[data-stop-sequence]")) window.stopRowObservers.add(this);
      }
    };
  });
  const stopRowObserverCount = () => page.evaluate(() => window.stopRowObservers.size);
  const marker = busMarkerAt(page, "상행 정류장 8");
  const row = page
    .getByRole("region", { name: "판정보드 정류장 목록", exact: true })
    .locator("li[data-stop-sequence='8'] [data-timeline-sequence]");
  // 버스 표시는 정류장 사이에 놓일 수 있어서, 행과 떨어진 거리가 펼친 뒤에도 같은지 본다.
  const offsetFromRow = async () => (await marker.boundingBox())!.y - (await row.boundingBox())!.y;
  await openBoard(page);
  await settleMarkers(page);
  await expect(marker).toBeVisible();
  const before = await stopRowObserverCount();
  expect(before).toBeGreaterThan(0);

  for (const observedAt of ["2026-09-16T08:00:20+09:00", "2026-09-16T08:00:40+09:00"]) {
    api.data.watch.observedAt = observedAt;
    const refreshed = page.waitForResponse((response) => new URL(response.url()).pathname === apiPaths.watch);
    await page.clock.fastForward(pollIntervalMs);
    await (await refreshed).finished();
    await settleMarkers(page);
  }
  expect(await stopRowObserverCount()).toBe(before);

  const rowTop = async () => (await row.boundingBox())!.y;
  const collapsedTop = await rowTop();
  const collapsedOffset = await offsetFromRow();
  await page
    .getByRole("region", { name: "판정보드 정류장 목록", exact: true })
    .getByRole("button", { name: /^상행 정류장 2/ })
    .and(page.locator("button[aria-expanded]"))
    .click();
  await expect.poll(rowTop).toBeGreaterThan(collapsedTop);
  await expect(async () => {
    await settleMarkers(page);
    expect(Math.abs((await offsetFromRow()) - collapsedOffset)).toBeLessThan(1);
  }).toPass();
});
