import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { pinGoogleFonts } from "./google-fonts";

interface StoryEntry {
  id: string;
  title: string;
  name: string;
  type: string;
  tags: string[];
}

interface StorybookPreviewHandle {
  currentRender?: {
    id?: string;
    phase?: string;
  };
}

const SKIP_VISUAL_TAG = "skip-visual";
const SNAPSHOT_DIRECTORY = path.resolve(import.meta.dirname, "__screenshots__");
const BASE_STORY_TIMEOUT_MS = 30_000;
const PER_STORY_TIMEOUT_MS = 10_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function storyEntryFrom(rawEntry: unknown): StoryEntry | null {
  if (!isRecord(rawEntry)) return null;
  const { id, title, name, type, tags } = rawEntry;
  if (typeof id !== "string" || typeof title !== "string" || typeof name !== "string" || typeof type !== "string") {
    return null;
  }
  const normalizedTags = Array.isArray(tags) ? tags.filter((tag): tag is string => typeof tag === "string") : [];
  return { id, title, name, type, tags: normalizedTags };
}

function visualStoriesFrom(rawIndex: unknown): StoryEntry[] {
  if (!isRecord(rawIndex) || !isRecord(rawIndex.entries)) {
    throw new Error("Storybook index.json 형식을 해석하지 못했습니다.");
  }

  const stories: StoryEntry[] = [];
  for (const rawEntry of Object.values(rawIndex.entries)) {
    const entry = storyEntryFrom(rawEntry);
    if (!entry) continue;
    if (entry.type !== "story") continue;
    if (entry.tags.includes(SKIP_VISUAL_TAG)) continue;
    stories.push(entry);
  }
  return stories.sort((left, right) => left.id.localeCompare(right.id));
}

function orphanSnapshotNamesFrom(existingFileNames: string[], stories: StoryEntry[]): string[] {
  const expectedNames = new Set(stories.map((story) => `${story.id}.png`));
  return existingFileNames
    .filter((fileName) => fileName.endsWith(".png") && !expectedNames.has(fileName))
    .sort((left, right) => left.localeCompare(right));
}

async function fetchVisualStories(page: Page): Promise<StoryEntry[]> {
  const response = await page.request.get("/index.json");
  if (!response.ok()) {
    throw new Error(`Storybook index.json 요청에 실패했습니다(상태 코드 ${response.status()}).`);
  }
  const rawIndex: unknown = await response.json();
  const stories = visualStoriesFrom(rawIndex);
  if (stories.length === 0) {
    throw new Error("시각 회귀 검사 대상 story를 하나도 찾지 못했습니다.");
  }
  return stories;
}

async function waitForStoryReady(page: Page, storyId: string): Promise<void> {
  try {
    await page.waitForFunction(
      (targetStoryId) => {
        const previewHost = window as Window & { __STORYBOOK_PREVIEW__?: StorybookPreviewHandle };
        const currentRender = previewHost.__STORYBOOK_PREVIEW__?.currentRender;
        if (!currentRender) return false;
        return (
          currentRender.id === targetStoryId &&
          (currentRender.phase === "finished" || currentRender.phase === "errored")
        );
      },
      storyId,
      { timeout: 15_000 },
    );
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`story 렌더링과 play 함수가 시간 안에 끝나지 않았습니다(${storyId}): ${reason}`, { cause: error });
  }

  const storyErrorText = await page.evaluate(() => {
    if (!document.body.classList.contains("sb-show-errordisplay")) return null;
    const messageElement = document.querySelector("#error-message");
    const stackElement = document.querySelector("#error-stack");
    const combined = [messageElement?.textContent, stackElement?.textContent]
      .filter((part): part is string => Boolean(part && part.trim().length > 0))
      .join("\n");
    return combined || "알 수 없는 Storybook 렌더링 오류";
  });

  if (storyErrorText) {
    throw new Error(`story 렌더링 또는 play 함수 실행 중 오류가 발생했습니다(${storyId}): ${storyErrorText}`);
  }

  const rootChildCount = await page.evaluate(() => document.querySelector("#storybook-root")?.childElementCount ?? 0);
  if (rootChildCount === 0) {
    throw new Error(`story 루트(#storybook-root)가 비어 있습니다(${storyId}).`);
  }
}

async function waitForStoryFonts(page: Page, storyId: string): Promise<void> {
  let fontTimeoutHandle: ReturnType<typeof setTimeout> | undefined;
  try {
    const loadFonts = page.evaluate(async () => {
      await document.fonts.ready;
      const pageText = document.body.innerText;
      const notoSampleText = `${pageText}가`;
      await Promise.all([
        document.fonts.load('400 20px "Do Hyeon"', "연어버스"),
        document.fonts.load('400 16px "Noto Sans KR"', notoSampleText),
        ...[500, 600, 700].map((weight) => document.fonts.load(`${weight} 16px "Noto Sans KR"`, pageText)),
      ]);
      await document.fonts.ready;
      // 스타일시트 요청이 실패하면 document.fonts에 해당 글꼴 자체가 없어 check만으로는 true가 됩니다.
      const hasLoadedNotoSans = [...document.fonts].some(
        (font) => font.family.replace(/["']/g, "") === "Noto Sans KR" && font.status === "loaded",
      );
      if (!hasLoadedNotoSans || !document.fonts.check('400 16px "Noto Sans KR"', "가")) {
        throw new Error("Noto Sans KR 글꼴을 받지 못했습니다.");
      }
    });
    const fontTimeout = new Promise<never>((_, reject) => {
      fontTimeoutHandle = setTimeout(() => {
        reject(new Error("10초 안에 글꼴 로딩이 끝나지 않았습니다."));
      }, 10_000);
    });
    await Promise.race([loadFonts, fontTimeout]);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`story 글꼴을 불러오지 못했습니다(${storyId}): ${reason}`, { cause: error });
  } finally {
    clearTimeout(fontTimeoutHandle);
  }
}

async function waitForStoryImages(page: Page, storyId: string): Promise<void> {
  try {
    await page.evaluate(async () => {
      const images = [...document.querySelectorAll<HTMLImageElement>("#storybook-root img")];
      await Promise.all(
        images.map(async (image) => {
          if (!image.complete) {
            await new Promise<void>((resolve, reject) => {
              image.addEventListener("load", () => resolve(), { once: true });
              image.addEventListener("error", () => reject(new Error(`이미지를 불러오지 못했습니다: ${image.src}`)), {
                once: true,
              });
            });
          }
          if (image.naturalWidth === 0) {
            throw new Error(`이미지가 비어 있습니다: ${image.src}`);
          }
          await image.decode();
        }),
      );
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      });
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`story 이미지를 불러오지 못했습니다(${storyId}): ${reason}`, { cause: error });
  }
}

test.describe("공용 컴포넌트 story 시각 회귀", () => {
  test("모든 대상 story가 기준 그림과 일치해야 합니다", async ({ page }) => {
    const stories = await fetchVisualStories(page);
    test.setTimeout(BASE_STORY_TIMEOUT_MS + stories.length * PER_STORY_TIMEOUT_MS);
    await pinGoogleFonts(page);

    for (const story of stories) {
      await test.step(`${story.title} / ${story.name} (${story.id})`, async () => {
        const pageErrors: string[] = [];
        const recordPageError = (error: Error) => {
          pageErrors.push(error.message);
        };
        page.on("pageerror", recordPageError);
        try {
          await page.goto(`/iframe.html?id=${encodeURIComponent(story.id)}&viewMode=story`, {
            waitUntil: "domcontentloaded",
          });
          await waitForStoryReady(page, story.id);
          await waitForStoryFonts(page, story.id);
          await waitForStoryImages(page, story.id);

          if (pageErrors.length > 0) {
            throw new Error(`story 실행 중 페이지 오류가 발생했습니다(${story.id}): ${pageErrors.join("; ")}`);
          }

          await expect.soft(page, `story 시각 회귀 불일치(${story.id})`).toHaveScreenshot(`${story.id}.png`, {
            animations: "disabled",
            threshold: 0,
            maxDiffPixels: 0,
          });
        } finally {
          page.off("pageerror", recordPageError);
        }
      });
    }
  });

  test("삭제되었거나 제외된 story의 기준 그림이 남아 있지 않아야 합니다", async ({ page }) => {
    const stories = await fetchVisualStories(page);
    if (!existsSync(SNAPSHOT_DIRECTORY)) {
      return;
    }

    const existingFileNames = readdirSync(SNAPSHOT_DIRECTORY);
    const orphanNames = orphanSnapshotNamesFrom(existingFileNames, stories);
    expect(orphanNames, `삭제되었거나 제외된 story의 기준 그림이 남아 있습니다: ${orphanNames.join(", ")}`).toEqual([]);
  });
});
