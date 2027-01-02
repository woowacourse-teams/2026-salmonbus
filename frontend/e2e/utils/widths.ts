import type { Page } from "@playwright/test";

// 두 너비에서 레이아웃을 확인한 뒤 다음 단계도 320px에서 시작하도록 화면 너비를 복원한다.
export async function checkAtBothWidths(page: Page, check: (width: number) => Promise<void>) {
  const height = page.viewportSize()?.height ?? 844;
  await check(320);
  await page.setViewportSize({ width: 425, height });
  await check(425);
  await page.setViewportSize({ width: 320, height });
}
