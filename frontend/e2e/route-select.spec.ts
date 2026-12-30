import type { Page } from "@playwright/test";
import { apiPaths, routeId } from "./fixtures/mock-data";
import { test, expect } from "./fixtures/api";
import {
  finishSearchNavigation,
  inServiceSection,
  openRouteSearch,
  pickRoute,
  routeButton,
  routeSearchBackLink,
  routeSearchEntry,
  routeSearchInput,
  selectRoute,
} from "./utils/route-select";
import { boardBackLink } from "./utils/verdict-board";

test.use({
  viewport: { width: 390, height: 844 },
  reducedMotion: "reduce",
});

test("홈에서 검색창을 누르면 검색 화면으로 이동하고 입력창에 포커스가 간다", async ({ page }) => {
  await page.goto("/");

  await openRouteSearch(page);

  await expect(routeSearchInput(page)).toBeFocused();
  await expect(routeSearchInput(page)).toHaveValue("");

  await test.step("키보드로 검색바에 들어와 Enter를 눌러도 검색 화면으로 이동한다", async () => {
    await routeSearchBackLink(page).click();
    await expect(page).toHaveURL("/");
    await routeSearchEntry(page).focus();
    await routeSearchEntry(page).press("Enter");
    await finishSearchNavigation(page);
    await expect(routeSearchInput(page)).toBeFocused();
  });
});

test("키보드로 홈 검색바에 들어와 바로 입력하면 친 글자가 검색 화면 입력창에 남는다", async ({ page }) => {
  await page.goto("/");
  await routeSearchEntry(page).focus();

  await routeSearchEntry(page).press("3");
  await finishSearchNavigation(page);

  await expect(routeSearchInput(page)).toBeFocused();
  await expect(routeSearchInput(page)).toHaveValue("3");
});

test("노선 조회가 실패하면 다시 시도할 수 있고, 재시도도 실패하면 안내를 유지하다 성공하면 노선을 선택할 수 있다", async ({
  page,
  api,
}) => {
  api.mode.routes = "network-error";
  await page.goto("/");
  await openRouteSearch(page);

  const status = page.getByRole("main").getByRole("status");
  const retry = page.getByRole("button", { name: "다시 시도하기", exact: true });
  await test.step("첫 조회 실패", async () => {
    await expect(status).toHaveText("노선을 불러오지 못했어요");
    await expect(retry).toBeVisible();
    await expect(routeButton(page)).toHaveCount(0);
  });

  await test.step("재시도도 실패", async () => {
    const requestsBeforeRetry = api.requests.routes;
    const failedRequest = page.waitForEvent(
      "requestfailed",
      (request) => new URL(request.url()).pathname === apiPaths.routes,
    );
    await retry.click();
    await failedRequest;
    expect(api.requests.routes).toBeGreaterThan(requestsBeforeRetry);

    await expect(status).toHaveText("노선을 불러오지 못했어요");
    await expect(retry).toBeVisible();
    await expect(retry).toBeEnabled();
    await expect(page.getByText("노선을 불러오는 중이에요", { exact: true })).not.toBeVisible();
    await expect(routeButton(page)).toHaveCount(0);
  });

  await test.step("재시도 성공 뒤 노선 선택", async () => {
    // 요청 횟수가 아니라 사용자 재시도 단계에 맞춰 응답을 변경한다.
    api.mode.routes = "success";
    const response = page.waitForResponse(
      (response) => new URL(response.url()).pathname === apiPaths.routes && response.status() === 200,
    );
    await retry.click();
    await response;

    await expect(status).toHaveText("서비스 중 노선 1개");
    const watchResponse = page.waitForResponse(
      (response) => new URL(response.url()).pathname === apiPaths.watch && response.status() === 200,
    );
    await pickRoute(page);
    expect(await (await watchResponse).finished()).toBeNull();
  });
});

test("지우기 버튼을 누르면 입력이 사라지고 서비스 중 노선 전체가 다시 보이며 입력창에 포커스가 남는다", async ({
  page,
  api,
}) => {
  api.data.routes.routes.push({
    id: "200000002",
    displayName: "5600",
    startStopName: "다른 기점",
    endStopName: "다른 종점",
    status: "FORECAST_READY",
  });
  await page.goto("/");
  await openRouteSearch(page);
  const input = routeSearchInput(page);
  await input.fill("33");
  await expect(inServiceSection(page).getByRole("button")).toHaveText([/^3330/]);

  await page.getByRole("button", { name: "검색어 지우기", exact: true }).click();

  await expect(input).toHaveValue("");
  await expect(input).toBeFocused();
  await expect(inServiceSection(page).getByRole("button")).toHaveText([/^3330/, /^5600/]);
});

test("서비스 중 노선이 없을 때 다시 불러오기를 누르면 서비스 중 노선이 보이고 입력창에 포커스가 남는다", async ({
  page,
  api,
}) => {
  api.data.routes.routes = api.data.routes.routes.map((route) => ({ ...route, status: "PREPARING" }));
  await page.goto("/");
  await openRouteSearch(page);
  const reload = page.getByRole("button", { name: "다시 불러오기", exact: true });
  await expect(reload).toBeVisible();

  await test.step("다시 불러와도 서비스 중 노선이 없으면 같은 안내와 버튼이 다시 보인다", async () => {
    const stillEmpty = page.waitForResponse(
      (response) => new URL(response.url()).pathname === apiPaths.routes && response.status() === 200,
    );
    await reload.click();
    await stillEmpty;
    await expect(page.getByRole("main").getByRole("status")).toHaveText(
      "지금 볼 수 있는 노선이 없어요. 잠시 뒤에 다시 불러와 주세요.",
    );
    await expect(reload).toBeVisible();
    await expect(reload).toBeEnabled();
  });

  api.data.routes.routes = api.data.routes.routes.map((route) => ({ ...route, status: "FORECAST_READY" }));
  const response = page.waitForResponse(
    (response) => new URL(response.url()).pathname === apiPaths.routes && response.status() === 200,
  );
  await reload.click();
  await response;

  await expect(inServiceSection(page).getByRole("button")).toHaveText([/^3330/]);
  await expect(routeSearchInput(page)).toBeFocused();
});

async function pressRouteButton(page: Page) {
  const box = await routeButton(page).boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.down();
}

function pressStyleOf(page: Page) {
  return routeButton(page).evaluate((element) => {
    const { scale, backgroundColor } = getComputedStyle(element);
    return { scale, backgroundColor };
  });
}

// 데스크톱 프로젝트는 마우스가 줄 위에 있어 hover 배경도 같은 색이라, :active 배경은 hover가 없는 iphone-15에서 확인된다.
test("노선 줄을 누르는 동안 줄이 살짝 작아지고 배경이 깔린다", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  await openRouteSearch(page);
  const released = await pressStyleOf(page);

  await pressRouteButton(page);

  await expect.poll(async () => Number((await pressStyleOf(page)).scale)).toBeLessThan(Number(released.scale));
  await expect.poll(async () => (await pressStyleOf(page)).backgroundColor).not.toBe(released.backgroundColor);

  await test.step("동작 줄이기 설정이면 크기는 그대로고 배경만 깔린다", async () => {
    // 줄 밖에서 떼어 노선을 고르지 않는다.
    await page.mouse.move(0, 0);
    await page.mouse.up();
    await page.emulateMedia({ reducedMotion: "reduce" });
    const releasedWithoutMotion = await pressStyleOf(page);

    await pressRouteButton(page);

    // 스타일이 즉시 바뀌는지 확인하려고 재시도 없이 한 번만 측정한다.
    const pressed = await pressStyleOf(page);
    expect(pressed.scale).toBe(releasedWithoutMotion.scale);
    expect(pressed.backgroundColor).not.toBe(releasedWithoutMotion.backgroundColor);
  });
});

test("새로 생긴 서비스 중 노선은 다음 방문에 NEW로 보이고, 검색 화면을 연 채 7일이 지나면 검색어를 바꿀 때 NEW가 사라진다", async ({
  page,
  api,
}) => {
  await page.clock.setSystemTime(new Date("2027-01-10T08:00:00+09:00"));
  api.cacheMaxAgeSeconds = 0;
  await page.goto("/");
  await openRouteSearch(page);
  await routeSearchInput(page).fill("3");
  await expect(page.getByRole("main").getByRole("status")).toHaveText("일치하는 노선 1개");

  api.data.routes.routes.push({
    id: "200000002",
    displayName: "3000",
    startStopName: "새 기점",
    endStopName: "새 종점",
    status: "FORECAST_READY",
  });
  await routeSearchBackLink(page).click();
  await openRouteSearch(page);
  await routeSearchInput(page).fill("3");
  await expect(
    page.getByRole("button", { name: "3000번 노선, 새 노선, 새 기점부터 새 종점 구간", exact: true }),
  ).toContainText("NEW");

  await page.clock.setSystemTime(new Date("2027-01-18T08:00:00+09:00"));
  await routeSearchInput(page).fill("30");

  const expiredRoute = page.getByRole("button", { name: "3000번 노선, 새 기점부터 새 종점 구간", exact: true });
  await expect(expiredRoute).toBeVisible();
  await expect(expiredRoute).not.toContainText("NEW");
});

test("결과가 여러 개면 엔터를 눌러도 이동하지 않고, 결과를 하나로 좁혀 엔터를 누르면 그 노선의 판정 보드로 이동한다", async ({
  page,
  api,
}) => {
  api.data.routes.routes.push({
    id: "200000002",
    displayName: "3000",
    startStopName: "다른 기점",
    endStopName: "다른 종점",
    status: "FORECAST_READY",
  });
  await page.goto("/");
  await openRouteSearch(page);
  const status = page.getByRole("main").getByRole("status");

  await test.step("결과가 여러 개일 때 엔터", async () => {
    await routeSearchInput(page).fill("3");
    await expect(status).toHaveText("일치하는 노선 2개");
    await routeSearchInput(page).press("Enter");
    await expect(page).toHaveURL("/search");
  });

  await test.step("결과가 하나일 때 엔터", async () => {
    await routeSearchInput(page).fill("3330");
    await expect(status).toHaveText("일치하는 노선 1개");
    await routeSearchInput(page).press("Enter");
    await expect(page).toHaveURL(`/routes/${routeId}`);
  });
});

test("검색 화면으로 바로 들어와 노선을 고르면 판정 보드의 헤더 뒤로 가기와 브라우저 뒤로 가기가 모두 홈으로 간다", async ({
  page,
}) => {
  await page.goto("/search");
  await pickRoute(page);

  await test.step("헤더 뒤로 가기", async () => {
    await boardBackLink(page).click();
    await expect(page).toHaveURL("/");
    await expect(routeSearchEntry(page)).toBeVisible();
  });

  await test.step("앞으로 간 뒤 브라우저 뒤로 가기", async () => {
    await page.goForward();
    await expect(page).toHaveURL(`/routes/${routeId}`);
    await page.goBack();
    await expect(page).toHaveURL("/");
    await expect(routeSearchEntry(page)).toBeVisible();
  });

  await test.step("검색 화면으로 바로 들어와 뒤로 가기를 누르면 홈으로 간다", async () => {
    await page.goto("/search");
    await routeSearchBackLink(page).click();
    await expect(page).toHaveURL("/");
    await expect(routeSearchEntry(page)).toBeVisible();
  });
});

test("홈에서 검색해 연 판정 보드의 헤더 뒤로 가기와 브라우저 뒤로 가기는 검색 화면을 거치지 않고 홈으로 가고 방문 기록이 늘지 않는다", async ({
  page,
}) => {
  await page.goto("/");

  await test.step("검색 화면에서 뒤로 가기를 누르면 홈으로 가고 방문 기록이 늘지 않는다", async () => {
    const initialLength = await page.evaluate(() => history.length);
    await openRouteSearch(page);
    await routeSearchInput(page).fill("33");
    await routeSearchBackLink(page).click();
    await expect(page).toHaveURL("/");
    await expect(routeSearchEntry(page)).toBeVisible();
    expect(await page.evaluate(() => history.length)).toBe(initialLength + 1);
  });

  await selectRoute(page);
  const historyLength = await page.evaluate(() => history.length);

  await test.step("헤더 뒤로 가기", async () => {
    await boardBackLink(page).click();
    await expect(page).toHaveURL("/");
    await expect(routeSearchEntry(page)).toBeVisible();
    expect(await page.evaluate(() => history.length)).toBe(historyLength);
  });

  await test.step("앞으로 간 뒤 브라우저 뒤로 가기", async () => {
    await page.goForward();
    await expect(page).toHaveURL(`/routes/${routeId}`);
    await page.goBack();
    await expect(page).toHaveURL("/");
    await expect(routeSearchEntry(page)).toBeVisible();
  });
});

test("판정 보드로 바로 들어오면 헤더의 뒤로 가기가 노선 선택 화면으로 간다", async ({ page }) => {
  await page.goto(`/routes/${routeId}`);

  await boardBackLink(page).click();

  await expect(page).toHaveURL("/");
  await expect(routeSearchEntry(page)).toBeVisible();
});
