import { test, expect, defaultGroupId, storedFavorite } from "./fixtures/favorites";
import { routeId } from "./fixtures/mock-data";
import { captureEnabled } from "./utils/capture";
import { checkAtBothWidths } from "./utils/widths";

test.use({ viewport: { width: 425, height: 844 }, reducedMotion: "reduce" });
const secondGroupId = "10000000-0000-4000-8000-000000000003";

for (const screen of ["selection", "editor"] as const) {
  test(`즐겨찾기 ${screen} 조회 실패는 재시도 중 중복 요청을 막고 화면을 복원한다`, async ({
    page,
    favorites,
    api,
  }) => {
    const stop = api.data.watch.stops.find((candidate) => candidate.direction === "UP" && candidate.boardingAllowed)!;
    favorites.groups[0]!.favorites = [storedFavorite({ routeId, stopId: stop.stopId, direction: stop.direction })];
    if (screen === "editor") favorites.groups.push({ id: secondGroupId, name: "통학", favorites: [] });
    const endpoint = screen === "selection" ? "/api/me/favorite-groups" : "/api/me/favorites";
    let failed = screen !== "editor";
    let held = false;
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    await api.route(async (route) => {
      if (new URL(route.request().url()).pathname !== endpoint) {
        await route.fallback();
        return;
      }
      if (held) await pending;
      if (failed) {
        await route.fulfill({
          status: 503,
          json: { code: "SERVICE_UNAVAILABLE", message: "Unavailable", requestId: "retry-review" },
        });
      } else await route.fallback();
    });
    const retry = page.getByRole("button", { name: "다시 시도하기", exact: true });

    await test.step("첫 조회 실패 안내에서 재시도할 수 있다", async () => {
      if (screen === "selection") {
        await page.goto(`/routes/${routeId}`);
        await page.getByRole("button", { name: `${stop.name} 즐겨찾기`, exact: true }).click();
        await expect(page.getByRole("dialog").getByRole("button", { name: "닫기", exact: true })).toBeVisible();
        await expect(page.getByRole("dialog").getByRole("button", { name: "저장", exact: true })).toHaveCount(0);
        await expect(page.getByRole("dialog").getByRole("button", { name: "취소", exact: true })).toHaveCount(0);
      } else {
        await page.goto("/favorites");
        await expect(page.getByRole("tabpanel").getByText(stop.name, { exact: true })).toBeVisible();
        failed = true;
        await page.getByRole("button", { name: "그룹과 즐겨찾기 순서 편집", exact: true }).click();
      }
      await expect(retry).toBeVisible();
      if (screen === "editor") {
        const editor = page.getByRole("region", { name: "즐겨찾기 편집", exact: true });
        await expect(editor.locator("[data-group-drop-zone]")).toBeHidden();
        await expect(editor.getByRole("button", { name: "완료", exact: true })).toBeHidden();
      }
    });

    await test.step("재시도 요청 중에는 버튼을 잠그고 성공하면 해제한다", async () => {
      failed = false;
      held = true;
      try {
        await retry.click();
        const loading = page.getByRole("button", { name: "불러오는 중…", exact: true });
        await expect(loading).toBeDisabled();
        await expect(loading).toHaveAttribute("aria-busy", "true");
      } finally {
        release();
      }
      await expect(page.getByRole("button", { name: "불러오는 중…", exact: true })).toHaveCount(0);
    });

    await test.step("조회 성공 후에는 원래 화면에서 작업을 이어간다", async () => {
      if (screen === "selection") {
        const dialog = page.getByRole("dialog");
        const choice = dialog.getByRole("checkbox").first();
        await expect(choice).toBeFocused();
        await test.step("그룹 목록 갱신 실패에도 미저장 선택과 저장 동작을 유지한다", async () => {
          await choice.uncheck();
          failed = true;
          await page.evaluate(() => {
            window.dispatchEvent(new Event("offline"));
            window.dispatchEvent(new Event("online"));
          });
          await expect(dialog.getByText("즐겨찾기를 갱신하지 못했어요.", { exact: true })).toBeVisible();
          await expect(choice).not.toBeChecked();
          await expect(dialog.getByRole("button", { name: "저장", exact: true })).toBeEnabled();
          failed = false;
          await dialog.getByRole("button", { name: "저장", exact: true }).click();
          await expect(dialog).toHaveCount(0);
          expect(favorites.groups[0]!.favorites).toHaveLength(0);
        });
      } else {
        const editor = page.getByRole("region", { name: "즐겨찾기 편집", exact: true });
        await expect(editor.getByText(stop.name, { exact: true })).toBeVisible();
        await test.step("백그라운드 갱신 실패에도 편집한 그룹 순서를 유지하고 저장한다", async () => {
          await editor.getByRole("button", { name: "즐겨찾기 순서 변경", exact: true }).press("ArrowRight");
          const groups = editor.getByRole("list", { name: "그룹 순서", exact: true }).getByRole("listitem");
          await expect(groups.first()).toContainText("통학");
          failed = true;
          await page.evaluate(() => {
            window.dispatchEvent(new Event("offline"));
            window.dispatchEvent(new Event("online"));
          });
          await expect(editor.getByRole("alert")).toHaveText("즐겨찾기를 갱신하지 못했어요.");
          await expect(editor.locator("[data-group-drop-zone]")).toBeVisible();
          await expect(editor.getByText(stop.name, { exact: true })).toBeVisible();
          await expect(editor.getByRole("button", { name: "완료", exact: true })).toBeEnabled();
          await expect(groups.first()).toContainText("통학");
          failed = false;
          await editor.getByRole("button", { name: "완료", exact: true }).click();
          await expect(editor).toHaveCount(0);
          expect(favorites.groups.map((group) => group.name)).toEqual(["통학", "즐겨찾기"]);
        });
      }
    });
  });
}

test("비회원은 즐겨찾기를 요청하지 않고 로그인 후 조회를 시작한다", async ({ page, auth, favorites }) => {
  auth.member = null;
  await page.clock.install();
  await page.goto("/favorites");
  const guest = page.getByRole("region", { name: "내 정류장을 저장해 보세요", exact: true });
  await expect(guest).toBeVisible();
  await expect(guest).toContainText("로그인을 하면 자주 타는 노선과 정류장을");
  await expect(guest).toContainText("내 그룹에 모아 볼 수 있어요.");
  await expect(guest.getByRole("link", { name: "로그인 / 회원가입", exact: true })).toHaveAttribute(
    "href",
    "/login?returnTo=%2Ffavorites",
  );
  await page.setViewportSize({ width: 320, height: 844 });
  await page.evaluate(() => document.fonts.ready);
  await checkAtBothWidths(page, async () => {
    expect(await guest.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
  await page.clock.fastForward(120_000);
  await page.evaluate(() => {
    window.dispatchEvent(new Event("online"));
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
  });
  expect(favorites.requests).toHaveLength(0);

  await guest.getByRole("link", { name: "로그인 / 회원가입", exact: true }).click();
  await page.getByRole("button", { name: "카카오로 계속하기", exact: true }).click();
  await expect(page.getByRole("tab", { name: "즐겨찾기", exact: true })).toBeVisible();
  await expect(page.getByText("등록된 즐겨찾기가 없어요", { exact: true })).toBeVisible();
});

test("회원이 탭으로 돌아왔을 때 세션 조회가 실패해도 즐겨찾기를 유지하고 갱신한다", async ({
  page,
  favorites,
  api,
}) => {
  const [first, second] = api.data.watch.stops.filter((stop) => stop.direction === "UP" && stop.boardingAllowed);
  favorites.groups[0]!.favorites = [storedFavorite({ routeId, stopId: first!.stopId, direction: "UP" })];
  await page.goto("/favorites");
  const cards = page.getByRole("tabpanel");
  await expect(cards.getByText(first!.name, { exact: true })).toBeVisible();

  await page.route("**/api/auth/session", (route) =>
    route.fulfill({
      status: 503,
      json: { code: "SERVICE_UNAVAILABLE", message: "SERVICE_UNAVAILABLE", requestId: "auth-e2e" },
      headers: { "Cache-Control": "no-store" },
    }),
  );
  const failedSession = page.waitForResponse(
    (response) => new URL(response.url()).pathname === "/api/auth/session" && response.status() === 503,
  );
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await failedSession;

  // 비회원 화면으로 바뀌면 즐겨찾기를 다시 조회하지 않아서, 새로 저장된 정류장이 보이지 않는다.
  favorites.groups[0]!.favorites.push(storedFavorite({ routeId, stopId: second!.stopId, direction: "UP" }, 4));
  await page.evaluate(() => {
    window.dispatchEvent(new Event("offline"));
    window.dispatchEvent(new Event("online"));
  });
  await expect(cards.getByText(second!.name, { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "내 정류장을 저장해 보세요", exact: true })).toHaveCount(0);
});

test("즐겨찾기에서 그룹 목록이나 선택한 그룹의 조회에 실패하면 320px 화면에 오류 시안을 표시하고 재시도한다", async ({
  page,
  favorites,
  api,
}, testInfo) => {
  await page.setViewportSize({ width: 320, height: 844 });
  // 정류장이 있는 그룹이 먼저 선택되므로 첫 그룹에도 정류장을 둔다.
  const [firstStop, stop] = api.data.watch.stops.filter((stop) => stop.boardingAllowed);
  favorites.groups[0]!.favorites = [
    storedFavorite({ routeId, stopId: firstStop!.stopId, direction: firstStop!.direction }),
  ];
  favorites.groups.push({
    id: secondGroupId,
    name: "통학",
    favorites: [storedFavorite({ routeId, stopId: stop!.stopId, direction: stop!.direction }, 5)],
  });
  let failed = true;
  let groupFailed = true;
  await api.route(async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/me/favorite-groups" && failed) {
      await route.fulfill({
        status: 503,
        json: { code: "SERVICE_UNAVAILABLE", message: "Unavailable", requestId: "e2e-favorites" },
      });
    } else if (
      url.pathname === "/api/me/favorites" &&
      url.searchParams.get("groupId") === secondGroupId &&
      groupFailed
    ) {
      await route.abort("failed");
    } else await route.fallback();
  });
  await page.goto("/favorites");
  await expect(page.getByRole("alert")).toHaveText("즐겨찾기를 불러오지 못했어요");
  await expect(page.getByText("잠시 후 다시 시도해 주세요.", { exact: true })).toBeVisible();
  await expect(page.getByRole("tablist")).toHaveCount(0);
  await expect(page.getByText("등록된 즐겨찾기가 없어요", { exact: true })).toHaveCount(0);
  await checkAtBothWidths(page, async (width) => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    if (captureEnabled && width === 425)
      await testInfo.attach("즐겨찾기 조회 실패", { body: await page.screenshot(), contentType: "image/png" });
  });

  failed = false;
  await page.getByRole("button", { name: "다시 시도하기", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "즐겨찾기", exact: true })).toHaveAttribute("aria-selected", "true");
  expect(favorites.groups[0]!.id).toBe(defaultGroupId);

  await test.step("선택한 그룹 조회에 실패해도 재시도하면 같은 그룹의 즐겨찾기를 불러온다", async () => {
    await page.getByRole("tab", { name: "통학", exact: true }).click();
    await expect(page.getByRole("alert")).toHaveText("즐겨찾기를 불러오지 못했어요");
    await expect(page.getByRole("tab", { name: "통학", exact: true })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("tab", { name: "즐겨찾기", exact: true })).toBeEnabled();
    await expect(page.getByText("등록된 즐겨찾기가 없어요", { exact: true })).toHaveCount(0);

    groupFailed = false;
    await page.getByRole("button", { name: "다시 시도하기", exact: true }).click();
    await expect(page.getByRole("tab", { name: "통학", exact: true })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("tabpanel").getByText(stop!.name, { exact: true })).toBeVisible();
  });
});

test("즐겨찾기는 첫 그룹을 조회하고 탭 변경 시 선택한 그룹만 조회하며 ETA 없는 차량도 표시한다", async ({
  page,
  favorites,
  api,
}) => {
  const up = api.data.watch.stops.find((stop) => stop.direction === "UP" && stop.boardingAllowed)!;
  const down = api.data.watch.stops.find((stop) => stop.direction === "DOWN" && stop.boardingAllowed)!;
  favorites.groups[0]!.favorites = [storedFavorite({ routeId, stopId: up.stopId, direction: "UP" })];
  favorites.groups.push({
    id: secondGroupId,
    name: "통학",
    favorites: [storedFavorite({ routeId, stopId: down.stopId, direction: "DOWN" }, 4)],
  });
  favorites.etaByVehicleId = {
    "0": { status: "UNAVAILABLE", reason: "VEHICLE_NOT_MATCHED" },
    "2": { status: "AVAILABLE", expectedArrivalAt: "2026-09-16T08:09:00+09:00", remainingSeconds: 540 },
  };
  await page.goto("/favorites");
  await expect(page.getByRole("tab", { name: "즐겨찾기", exact: true })).toHaveAttribute("aria-selected", "true");
  const cards = page.getByRole("tabpanel");
  await expect(cards.getByText(up.name, { exact: true })).toBeVisible();
  await expect(
    cards.getByText(
      `${api.data.watch.route.directions.find((direction) => direction.id === "UP")!.terminalStopName} 방면`,
      { exact: true },
    ),
  ).toBeVisible();
  const arrivalRows = cards.getByRole("listitem").getByRole("listitem");
  await expect(arrivalRows).toHaveText([
    /^3정류장 전\s*도착 시 7석 예상해요$/,
    /^8분 남음\s*7정류장 전\s*도착 시 4석 예상해요$/,
    /^9분 남음\s*11정류장 전\s*도착 시 1석 예상해요$/,
  ]);
  await expect(cards.getByText(/확인 중|시간 정보 없음|도착 정보 없음/)).toHaveCount(0);
  const queries = () => favorites.requests.filter((request) => request.path === "/api/me/favorites");
  expect(queries().every((request) => request.query.includes(defaultGroupId))).toBe(true);
  await page.getByRole("tab", { name: "즐겨찾기", exact: true }).press("ArrowRight");
  await expect(page.getByRole("tab", { name: "통학", exact: true })).toBeFocused();
  await expect(cards.getByText(down.name, { exact: true })).toBeVisible();
  expect(queries().at(-1)?.query).toContain(secondGroupId);
  await page.reload();
  await expect(page.getByRole("tab", { name: "즐겨찾기", exact: true })).toHaveAttribute("aria-selected", "true");
  await cards.getByRole("link").first().click();
  await expect(page).toHaveURL(`/routes/${routeId}?direction=UP&stopId=${up.stopId}`);
});

test("그룹을 전환하면 응답 전까지 스켈레톤을 보여주고 응답 후 새 항목을 표시한다", async ({
  page,
  favorites,
  api,
  browserName,
}) => {
  const [first, second] = api.data.watch.stops.filter((stop) => stop.direction === "UP" && stop.boardingAllowed);
  favorites.groups[0]!.favorites = [storedFavorite({ routeId, stopId: first!.stopId, direction: "UP" })];
  favorites.groups.push({
    id: secondGroupId,
    name: "통학",
    favorites: [storedFavorite({ routeId, stopId: second!.stopId, direction: "UP" }, 4)],
  });
  let release = () => {};
  const response = new Promise<void>((resolve) => {
    release = resolve;
  });
  await api.route(async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/me/favorites" && url.searchParams.get("groupId") === secondGroupId) await response;
    await route.fallback();
  });
  await page.goto("/favorites");
  const panel = page.getByRole("tabpanel");
  const skeleton = panel.getByTestId("favorite-cards-skeleton");
  await expect(panel.getByText(first!.name, { exact: true })).toBeVisible();
  try {
    await page.getByRole("tab", { name: "통학", exact: true }).click();
    await expect(panel).toHaveAttribute("aria-busy", "true");
    await expect(skeleton).toBeVisible();
    await expect(panel.getByText(first!.name, { exact: true })).toHaveCount(0);
    await expect(panel.getByText("등록된 즐겨찾기가 없어요", { exact: true })).toHaveCount(0);
    await page.getByRole("tab", { name: "통학", exact: true }).focus();
    const tabKey = browserName === "webkit" ? "Alt+Tab" : "Tab";
    await page.keyboard.press(tabKey);
    await expect(page.getByRole("button", { name: "그룹 추가", exact: true })).toBeFocused();
    await page.keyboard.press(tabKey);
    await expect(page.getByRole("button", { name: "그룹과 즐겨찾기 순서 편집", exact: true })).toBeFocused();
    await page.keyboard.press(tabKey);
    await expect(page.getByRole("link", { name: "홈", exact: true })).toBeFocused();
  } finally {
    release();
  }
  await expect(panel.getByText(second!.name, { exact: true })).toBeVisible();
  await expect(panel.getByText(first!.name, { exact: true })).toHaveCount(0);
  await expect(panel).toHaveAttribute("aria-busy", "false");
  await expect(skeleton).toHaveCount(0);
  await expect(panel.getByRole("list").first().getByRole("link")).toBeVisible();
});

test("그룹을 빠르게 다시 바꾸면 늦게 도착한 이전 응답을 표시하지 않는다", async ({ page, favorites, api }) => {
  const stop = api.data.watch.stops.find((stop) => stop.boardingAllowed)!;
  favorites.groups[0]!.favorites = [storedFavorite({ routeId, stopId: stop.stopId, direction: stop.direction })];
  favorites.groups.push({ id: secondGroupId, name: "통학", favorites: [] });
  let release = () => {};
  const response = new Promise<void>((resolve) => {
    release = resolve;
  });
  let finish = () => {};
  const completed = new Promise<void>((resolve) => {
    finish = resolve;
  });
  await api.route(async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname !== "/api/me/favorites" || url.searchParams.get("groupId") !== secondGroupId) {
      await route.fallback();
      return;
    }
    await response;
    try {
      await route.fallback();
    } finally {
      finish();
    }
  });
  await page.goto("/favorites");
  const panel = page.getByRole("tabpanel");
  await expect(panel.getByText(stop.name, { exact: true })).toBeVisible();
  const requested = page.waitForRequest(
    (request) => new URL(request.url()).searchParams.get("groupId") === secondGroupId,
  );
  try {
    await page.getByRole("tab", { name: "통학", exact: true }).click();
    await requested;
    await page.getByRole("tab", { name: "즐겨찾기", exact: true }).click();
    await expect(panel).toHaveAttribute("aria-busy", "false");
  } finally {
    release();
  }
  await completed;
  await expect(panel.getByText(stop.name, { exact: true })).toBeVisible();
  await expect(panel.getByText("등록된 즐겨찾기가 없어요", { exact: true })).toHaveCount(0);
  await expect(panel.getByRole("list").first().getByRole("link")).toBeVisible();
});

test("가득 찬 그룹은 새 정류장 저장을 막고 기존 선택은 유지하며 한 그룹씩 또는 전체에서 해제한다", async ({
  page,
  favorites,
  api,
}) => {
  const [first, second, third] = api.data.watch.stops.filter((stop) => stop.direction === "UP" && stop.boardingAllowed);
  const target = { routeId, stopId: first!.stopId, direction: "UP" as const };
  favorites.groups[0]!.favorites = [storedFavorite(target), storedFavorite({ ...target, stopId: second!.stopId }, 5)];
  favorites.groups.push({ id: secondGroupId, name: "통학", favorites: [storedFavorite(target, 4)] });
  await page.goto(`/routes/${routeId}`);
  const star = page.getByRole("button", { name: `${first!.name} 즐겨찾기`, exact: true });
  await test.step("가득 찬 그룹에 새 정류장을 고르면 저장을 막는다", async () => {
    await page.getByRole("button", { name: `${third!.name} 즐겨찾기`, exact: true }).click();
    const dialog = page.getByRole("dialog");
    const count = dialog.locator("label", { hasText: "즐겨찾기" });
    await expect(count).toContainText("2 / 2");
    await dialog.getByRole("checkbox", { name: /즐겨찾기/ }).check();
    await expect(count).toContainText("3 / 2");
    await expect(dialog.getByRole("button", { name: "저장", exact: true })).toBeDisabled();
    await expect(dialog.getByRole("alert")).toContainText("2개까지");
    await dialog.getByRole("checkbox", { name: /즐겨찾기/ }).uncheck();
    await expect(count).toContainText("2 / 2");
    await expect(dialog.getByRole("alert")).toHaveCount(0);
    await dialog.getByRole("button", { name: "취소", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect(favorites.requests.some((request) => request.method === "PUT")).toBe(false);
  });
  await test.step("기존 선택이 있는 가득 찬 그룹에서 해제한다", async () => {
    await star.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("checkbox", { name: /즐겨찾기/ })).toBeChecked();
    await expect(dialog.locator("label", { hasText: "즐겨찾기" })).toContainText("2 / 2");
    await expect(dialog.getByRole("button", { name: "저장", exact: true })).toBeEnabled();
    await dialog.getByRole("checkbox", { name: /즐겨찾기/ }).uncheck();
    await expect(dialog.locator("label", { hasText: "즐겨찾기" })).toContainText("1 / 2");
    await dialog.getByRole("button", { name: "저장", exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await expect(star).toHaveAttribute("aria-pressed", "true");
  });
  await test.step("남은 그룹에서도 해제한다", async () => {
    await star.click();
    const dialog = page.getByRole("dialog");
    await expect(page.getByText("변경사항을 저장했습니다", { exact: true })).toBeVisible();
    await dialog.getByRole("checkbox", { name: /통학/ }).uncheck();
    await dialog.getByRole("button", { name: "저장", exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await expect(star).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByText("변경사항을 저장했습니다", { exact: true })).toBeVisible();
    expect(favorites.groups[0]!.favorites.map((favorite) => favorite.stopId)).toEqual([second!.stopId]);
    expect(favorites.groups[1]!.favorites).toHaveLength(0);
  });
  await test.step("서버가 저장을 거절하면 창과 선택을 유지하고 같은 선택으로 다시 저장한다", async () => {
    await star.click();
    const dialog = page.getByRole("dialog");
    const choice = dialog.getByRole("checkbox", { name: /즐겨찾기/ });
    await choice.check();
    favorites.mutationError = "FAVORITE_LIMIT_EXCEEDED";
    await dialog.getByRole("button", { name: "저장", exact: true }).click();
    await expect(dialog.getByRole("alert")).toContainText("2개까지");
    await expect(page.getByText("즐겨찾기를 저장했습니다", { exact: true })).toHaveCount(0);
    await expect(choice).toBeChecked();
    expect(favorites.groups[0]!.favorites).toHaveLength(1);
    favorites.mutationError = null;
    await dialog.getByRole("button", { name: "저장", exact: true }).click();
    await expect(dialog).not.toBeVisible();
    expect(favorites.groups[0]!.favorites).toHaveLength(2);
    await expect(page.getByText("즐겨찾기를 저장했습니다", { exact: true })).toBeVisible();
  });
});

test("그룹과 즐겨찾기 순서를 키보드로 편집하고 전체 ID 목록으로 저장한다", async ({ page, favorites, api }) => {
  const [first, second] = api.data.watch.stops.filter((stop) => stop.direction === "UP" && stop.boardingAllowed);
  favorites.groups[0]!.favorites = [
    storedFavorite({ routeId, stopId: first!.stopId, direction: "UP" }),
    storedFavorite({ routeId, stopId: second!.stopId, direction: "UP" }, 5),
  ];
  favorites.groups.push({ id: secondGroupId, name: "통학", favorites: [] });
  await page.goto("/favorites");
  await page.getByRole("button", { name: "그룹과 즐겨찾기 순서 편집" }).click();
  const editor = page.getByRole("region", { name: "즐겨찾기 편집", exact: true });
  const groupGrip = editor.getByRole("button", { name: "즐겨찾기 순서 변경", exact: true });
  await groupGrip.focus();
  await groupGrip.press("ArrowRight");
  const favoriteGrip = editor.getByRole("button", { name: new RegExp(`${first!.name} 순서 변경$`) });
  await favoriteGrip.focus();
  await favoriteGrip.press("ArrowDown");
  await editor.getByRole("button", { name: "완료", exact: true }).click();
  await expect(editor).not.toBeVisible();
  expect(favorites.groups.map((group) => group.id)).toEqual([secondGroupId, defaultGroupId]);
  expect(favorites.groups[1]!.favorites.map((favorite) => favorite.stopId)).toEqual([second!.stopId, first!.stopId]);
  await page.reload();
  await expect(page.getByRole("tab", { name: "즐겨찾기", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tabpanel").getByText(second!.name, { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "통학", exact: true }).click();
  await expect(page.getByText("등록된 즐겨찾기가 없어요", { exact: true })).toBeVisible();
});

// 상태별 문구는 favoriteStatusLabelOf.test.ts에서 검증한다. 여기서는 즐겨찾기 링크와 재시도 버튼이 표시되는 조건을 확인한다.

for (const [status, label] of [
  ["NO_VEHICLE", "도착 예정 차량이 없어요"],
  ["UNAVAILABLE", "현재 노선에서 이 정류장을 이용할 수 없어요"],
  ["ERROR", "정류장 정보를 불러오지 못했어요"],
] as const) {
  test(`즐겨찾기의 ${status} 항목도 유지하고 상태를 안내한다`, async ({ page, favorites, api }) => {
    const stop = api.data.watch.stops.find((stop) => stop.boardingAllowed)!;
    const saved = storedFavorite({ routeId, stopId: stop.stopId, direction: stop.direction });
    favorites.groups[0]!.favorites = [saved];
    favorites.statuses[saved.id] = status;
    await page.goto("/favorites");
    const panel = page.getByRole("tabpanel");
    await expect(panel.getByText(label, { exact: true })).toBeVisible();
    if (status === "NO_VEHICLE") {
      await expect(panel.getByRole("list").first().getByRole("link")).toContainText(stop.name);
    } else {
      await expect(panel.getByRole("list").first().getByRole("link")).toHaveCount(0);
      await expect(panel.getByText("노선 정보 없음", { exact: true })).toHaveCount(0);
      await expect(panel.getByText("정류장 정보 없음", { exact: true })).toHaveCount(0);
    }
    if (status === "UNAVAILABLE" || status === "ERROR") {
      await expect(panel.getByText("상행", { exact: true })).toHaveCount(0);
      await expect(panel.getByText("하행", { exact: true })).toHaveCount(0);
    }
    if (status === "ERROR") {
      const message = panel.getByText(label, { exact: true });
      const retry = panel.getByRole("button", { name: "다시 시도하기", exact: true });
      await page.setViewportSize({ width: 320, height: 844 });
      await checkAtBothWidths(page, async (width) => {
        expect(await message.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
        const retryBounds = (await retry.boundingBox())!;
        expect(retryBounds.x).toBeGreaterThanOrEqual(0);
        expect(retryBounds.x + retryBounds.width).toBeLessThanOrEqual(width);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      });
      favorites.statuses[saved.id] = "READY";
      await retry.click();
      await expect(panel.getByText("11정류장 전", { exact: true })).toBeVisible();
      await expect(panel.getByText("시간 정보 없음")).toHaveCount(0);
    }
    expect(favorites.groups[0]!.favorites).toHaveLength(1);
  });
}

test("구분이 필요한 즐겨찾기 두 개는 320px에서 저장한 방면을 표시한다", async ({ page, favorites, api }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  const up = api.data.watch.stops.find((stop) => stop.direction === "UP" && stop.boardingAllowed)!;
  const down = api.data.watch.stops.find((stop) => stop.direction === "DOWN" && stop.boardingAllowed)!;
  const first = storedFavorite({ routeId, stopId: up.stopId, direction: "UP" });
  const second = storedFavorite({ routeId, stopId: down.stopId, direction: "DOWN" }, 5);
  favorites.groups[0]!.favorites = [first, second];
  favorites.statuses[first.id] = "AMBIGUOUS";
  favorites.statuses[second.id] = "AMBIGUOUS";
  await page.goto("/favorites");
  const panel = page.getByRole("tabpanel");
  await expect(panel.getByText("승차할 정류장을 다시 확인해 주세요", { exact: true })).toHaveCount(2);
  const cards = panel.getByRole("listitem");
  await expect(cards).toHaveCount(2);
  await expect(cards.first().getByText("상행", { exact: true })).toBeVisible();
  await expect(cards.last().getByText("하행", { exact: true })).toBeVisible();
  await expect(panel.getByRole("list").first().getByRole("link")).toHaveCount(0);
  await page.getByRole("button", { name: "그룹과 즐겨찾기 순서 편집", exact: true }).click();
  const editor = page.getByRole("region", { name: "즐겨찾기 편집", exact: true });
  await expect(editor.getByText("상행", { exact: true })).toBeVisible();
  await expect(editor.getByText("하행", { exact: true })).toBeVisible();
});

test("정보가 없는 항목은 안내 카드로 남기고 정상 카드는 저장한 방면으로 이동한다", async ({ page, favorites, api }) => {
  const up = api.data.watch.stops.find((stop) => stop.direction === "UP" && stop.boardingAllowed)!;
  const down = api.data.watch.stops.find((stop) => stop.direction === "DOWN" && stop.boardingAllowed)!;
  const unavailable = storedFavorite({ routeId, stopId: down.stopId, direction: "DOWN" });
  favorites.groups[0]!.favorites = [unavailable, storedFavorite({ routeId, stopId: up.stopId, direction: "UP" }, 5)];
  favorites.statuses[unavailable.id] = "UNAVAILABLE";
  await page.goto("/favorites");
  const panel = page.getByRole("tabpanel");
  await expect(panel.getByRole("list").first().getByRole("link")).toHaveCount(1);
  await expect(panel.getByText(up.name, { exact: true })).toBeVisible();
  await expect(panel.getByText("현재 노선에서 이 정류장을 이용할 수 없어요", { exact: true })).toBeVisible();
  await expect(panel.getByText("노선 정보 없음", { exact: true })).toHaveCount(0);
  await expect(panel.getByText("정류장 정보 없음", { exact: true })).toHaveCount(0);
  const ready = panel.getByRole("list").first().getByRole("link");
  await expect(ready).toHaveAttribute("href", `/routes/${routeId}?direction=UP&stopId=${up.stopId}`);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await ready.click();
  await expect(page).toHaveURL(`/routes/${routeId}?direction=UP&stopId=${up.stopId}`);

  await page.goto("/favorites");
  await page.getByRole("button", { name: "그룹과 즐겨찾기 순서 편집", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "즐겨찾기 편집", exact: true }).getByText(up.name, { exact: true }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "즐겨찾기 편집", exact: true })
      .getByRole("button", { name: "노선 정보 없음 · 정류장 정보 없음 순서 변경", exact: true }),
  ).toBeVisible();
  await expect(page.getByText(/undefined/)).toHaveCount(0);
});

test("순서 일부가 저장된 뒤 실패하면 저장된 부분을 유지하고 남은 요청만 재시도한다", async ({
  page,
  favorites,
  api,
}) => {
  const [first, second] = api.data.watch.stops.filter((stop) => stop.direction === "UP" && stop.boardingAllowed);
  favorites.groups[0]!.favorites = [
    storedFavorite({ routeId, stopId: first!.stopId, direction: "UP" }),
    storedFavorite({ routeId, stopId: second!.stopId, direction: "UP" }, 5),
  ];
  favorites.groups.push({ id: secondGroupId, name: "통학", favorites: [] });
  favorites.orderFailureGroupId = defaultGroupId;
  await page.goto("/favorites");
  await page.getByRole("button", { name: "그룹과 즐겨찾기 순서 편집" }).click();
  const editor = page.getByRole("region", { name: "즐겨찾기 편집", exact: true });
  await editor.getByRole("button", { name: "즐겨찾기 순서 변경", exact: true }).press("ArrowRight");
  await editor.getByRole("button", { name: new RegExp(`${first!.name} 순서 변경$`) }).press("ArrowDown");
  await editor.getByRole("button", { name: "완료", exact: true }).click();
  await expect(editor.getByText("일부 순서는 저장됐어요. 남은 작업을 다시 시도해 주세요.")).toHaveCount(0);
  await expect(editor.getByRole("button", { name: "다시 저장하기", exact: true })).toBeVisible();
  await expect(editor.getByRole("button", { name: "닫기", exact: true })).toBeEnabled();
  expect(favorites.groups.map((group) => group.id)).toEqual([secondGroupId, defaultGroupId]);
  expect(favorites.groups[1]!.favorites[0]!.stopId).toBe(first!.stopId);
  await test.step("저장 실패 뒤 삭제 실패를 다시 저장하기로 안내하지 않는다", async () => {
    await editor.getByRole("button", { name: `${first!.name} 삭제`, exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "즐겨찾기를 삭제할까요?", exact: true });
    favorites.mutationError = "SERVICE_UNAVAILABLE";
    await dialog.getByRole("button", { name: "삭제하기", exact: true }).click();
    await expect(dialog.getByRole("alert")).toHaveText("즐겨찾기를 삭제하지 못했어요. 다시 시도해 주세요.");
    await dialog.getByRole("button", { name: "취소", exact: true }).click();
    await expect(editor.getByRole("button", { name: "다시 저장하기", exact: true })).toHaveCount(0);
    await expect(editor.getByRole("button", { name: "완료", exact: true })).toBeEnabled();
    favorites.mutationError = null;
    await editor.getByRole("button", { name: "완료", exact: true }).click();
    await expect(editor.getByRole("button", { name: "다시 저장하기", exact: true })).toBeVisible();
  });
  favorites.orderFailureGroupId = null;
  await editor.getByRole("button", { name: "다시 저장하기", exact: true }).click();
  await expect(editor).not.toBeVisible();
  expect(favorites.requests.filter((request) => request.path === "/api/me/favorite-groups/order")).toHaveLength(1);
  expect(favorites.groups[1]!.favorites.map((favorite) => favorite.stopId)).toEqual([second!.stopId, first!.stopId]);
});

test("없어진 그룹 관리 주소로 들어오면 즐겨찾기 탭을 연다", async ({ page }) => {
  for (const retiredPath of [
    "/favorites/groups",
    `/favorites/groups/${defaultGroupId}`,
    `/mypage/groups/${defaultGroupId}`,
  ]) {
    await test.step(retiredPath, async () => {
      await page.goto(retiredPath);
      await expect(page).toHaveURL("/favorites");
      await expect(page.getByRole("tab", { name: "즐겨찾기", exact: true })).toBeVisible();
    });
  }
});

test("갱신 실패 중 도착 예정 시간이 지나면 시간을 감추고 좌석 예보와 즐겨찾기를 유지한다", async ({
  page,
  favorites,
  api,
}) => {
  const stop = api.data.watch.stops.find((stop) => stop.boardingAllowed)!;
  favorites.groups[0]!.favorites = [storedFavorite({ routeId, stopId: stop.stopId, direction: stop.direction })];
  await page.goto("/favorites");
  const panel = page.getByRole("tabpanel");
  await expect(panel.getByText("7분 남음", { exact: true })).toBeVisible();
  await expect(panel.getByText("시간 정보 없음", { exact: true })).toHaveCount(0);
  favorites.unavailable = true;
  await page.clock.runFor(481_000);
  await expect(panel.getByRole("list").first().getByRole("link").first().getByRole("listitem")).toHaveText([
    /^3정류장 전\s*도착 시 7석 예상해요$/,
    /^7정류장 전\s*도착 시 4석 예상해요$/,
    /^11정류장 전\s*도착 시 1석 예상해요$/,
  ]);
  await expect(panel.getByText("시간 정보 없음", { exact: true })).toHaveCount(0);
  await expect(panel.getByText("도착 시 7석 예상해요", { exact: true })).toBeVisible();
  await expect(page.getByText("즐겨찾기를 불러오지 못했어요", { exact: true })).toHaveCount(0);
  expect(favorites.groups[0]!.favorites).toHaveLength(1);
});

test("판정 보드에서 해제한 즐겨찾기는 탭으로 돌아와 응답을 기다리는 동안에도 보이지 않는다", async ({
  page,
  favorites,
  api,
}) => {
  const stop = api.data.watch.stops.find((item) => item.direction === "UP" && item.boardingAllowed)!;
  favorites.groups[0]!.favorites = [storedFavorite({ routeId, stopId: stop.stopId, direction: "UP" })];
  let hold = false;
  let held = 0;
  let release!: () => void;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    (url) => url.pathname === "/api/me/favorites",
    async (route) => {
      if (hold) {
        held += 1;
        await released;
      }
      await route.fallback();
    },
  );
  await page.goto("/favorites");
  const card = page.getByRole("tabpanel").getByText(stop.name, { exact: true });
  await expect(card).toBeVisible();

  await page.evaluate((path) => {
    history.pushState({}, "", path);
    dispatchEvent(new PopStateEvent("popstate"));
  }, `/routes/${routeId}`);
  const star = page.getByRole("button", { name: `${stop.name} 즐겨찾기`, exact: true });
  await expect(star).toHaveAttribute("aria-pressed", "true");
  await star.click();
  await expect(star).toHaveAttribute("aria-pressed", "false");

  hold = true;
  try {
    await page.evaluate(() => history.back());
    await expect.poll(() => held).toBeGreaterThan(0);
    await expect(page.getByRole("tabpanel")).toBeVisible();
    await expect(card).toHaveCount(0);
  } finally {
    release();
  }
});

test("다른 탭에서 계정을 바꿨다가 되돌려도 다른 계정의 즐겨찾기가 보이지 않는다", async ({
  page,
  auth,
  favorites,
  api,
}) => {
  const [mine, theirs] = api.data.watch.stops.filter((stop) => stop.direction === "UP" && stop.boardingAllowed);
  const groupsWith = (id: string, stopId: string) => [
    { id, name: "즐겨찾기", favorites: [storedFavorite({ routeId, stopId, direction: "UP" })] },
  ];
  const me = auth.member!;
  const myGroups = groupsWith(defaultGroupId, mine!.stopId);
  const theirGroups = groupsWith(secondGroupId, theirs!.stopId);
  let favoritesHeld: Promise<void> | null = null;
  let sessionHeld: Promise<void> | null = null;
  let groupRequests = 0;
  await page.route(
    (url) => url.pathname === "/api/me/favorites" || url.pathname === "/api/me/favorite-groups",
    async (route) => {
      if (new URL(route.request().url()).pathname.endsWith("-groups")) groupRequests += 1;
      await favoritesHeld;
      await route.fallback();
    },
  );
  await page.route("**/api/auth/session", async (route) => {
    await sessionHeld;
    await route.fallback();
  });
  const returnToTab = () =>
    page.evaluate(() => document.dispatchEvent(new Event("visibilitychange", { bubbles: true })));

  favorites.groups = myGroups;
  await page.goto("/favorites");
  const cards = page.getByRole("tabpanel");
  await expect(cards.getByText(mine!.name, { exact: true })).toBeVisible();

  // 쿠키의 계정은 바뀌었지만 화면에 이전 계정이 표시된 상태에서 즐겨찾기 응답이 도착하는 상황을 재현한다.
  let releaseSession!: () => void;
  sessionHeld = new Promise((resolve) => (releaseSession = resolve));
  auth.member = { ...me, id: "00000000-0000-4000-8000-000000000002" };
  favorites.groups = theirGroups;
  await returnToTab();
  await expect(cards.getByText(theirs!.name, { exact: true })).toBeVisible();
  releaseSession();
  sessionHeld = null;
  await expect.poll(() => groupRequests).toBe(3);
  await expect(cards.getByText(theirs!.name, { exact: true })).toBeVisible();

  let releaseFavorites!: () => void;
  favoritesHeld = new Promise((resolve) => (releaseFavorites = resolve));
  auth.member = me;
  favorites.groups = myGroups;
  try {
    await returnToTab();
    await expect.poll(() => groupRequests).toBe(5);
    await expect(cards.getByText(theirs!.name, { exact: true })).toHaveCount(0);
  } finally {
    releaseFavorites();
  }
  await expect(cards.getByText(mine!.name, { exact: true })).toBeVisible();
});

test("시간이 지나 돌아온 즐겨찾기는 새 응답이 오기 전까지 이전 버스 정보를 보여 주지 않는다", async ({
  page,
  favorites,
  api,
}) => {
  const stop = api.data.watch.stops.find((item) => item.direction === "UP" && item.boardingAllowed)!;
  favorites.groups[0]!.favorites = [storedFavorite({ routeId, stopId: stop.stopId, direction: "UP" })];
  let held: Promise<void> | null = null;
  let release!: () => void;
  let requests = 0;
  await page.route(
    (url) => url.pathname === "/api/me/favorites",
    async (route) => {
      requests += 1;
      await held;
      await route.fallback();
    },
  );
  await page.goto("/favorites");
  const bus = page.getByRole("tabpanel").getByText("3정류장 전", { exact: true });
  await expect(bus).toBeVisible();
  await page.evaluate(() => {
    history.pushState({}, "", "/my");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect(bus).toHaveCount(0);
  await page.clock.fastForward(120_000);

  const before = requests;
  held = new Promise<void>((resolve) => {
    release = resolve;
  });
  try {
    await page.evaluate(() => history.back());
    await expect.poll(() => requests).toBeGreaterThan(before);
    await expect(page.getByRole("tabpanel")).toBeAttached();
    await expect(bus).toHaveCount(0);
  } finally {
    release();
  }
  await expect(bus).toBeVisible();
});
