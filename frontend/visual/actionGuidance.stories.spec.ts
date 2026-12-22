import { expect, test } from "@playwright/test";

for (const leaveFirst of [false, true]) {
  const scenario = leaveFirst ? "요청을 시작한 쪽이 먼저 떠나도 남은 구독자가" : "같은 요청을 공유한 두 구독자가 모두";
  test(`${scenario} DISABLED를 받으면 행동 안내 조회를 멈춘다`, async ({ page }) => {
    let requests = 0;
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("https://fonts.googleapis.com/**", (route) => route.abort());
    await page.route("**/salmon-action*", async (route) => {
      requests += 1;
      await pending;
      await route.fulfill({ json: { kind: "DISABLED" } });
    });

    const count = page.getByRole("status", { name: "조회 중인 구독자 수" });
    try {
      const firstRequest = page.waitForRequest("**/salmon-action*");
      await page.goto("/iframe.html?id=tests-actionguidance--shared&viewMode=story");
      await firstRequest;
      await expect(count).toHaveText("1");
      await page.getByRole("button", { name: "두 번째 구독 시작" }).click();
      await expect(count).toHaveText("2");
      if (leaveFirst) {
        await page.getByRole("button", { name: "첫 번째 구독 해제" }).click();
        await expect(count).toHaveText("1");
      }
    } finally {
      release();
    }

    await expect(count).toHaveText("0");
    await expect(page.getByText("안내 없음", { exact: true })).toHaveCount(leaveFirst ? 1 : 2);
    expect(requests).toBe(1);
  });
}
