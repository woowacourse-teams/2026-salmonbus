import { test, expect } from "./fixtures/api";
import { routeSearchEntry } from "./utils/route-select";

// Playwright Test Agents의 planner와 generator는 이 테스트가 끝난 시점의 페이지에서 작업을 시작한다.
test("API 목 위에서 홈을 열고 에이전트가 조작할 수 있게 시계를 다시 흐르게 한다", async ({ page }) => {
  await page.goto("/");
  await expect(routeSearchEntry(page)).toBeVisible();
  // 에이전트의 브라우저 도구는 페이지의 setTimeout으로 작업 완료를 기다리므로 테스트 시계를 멈추면 응답하지 않는다.
  await page.clock.resume();
});
