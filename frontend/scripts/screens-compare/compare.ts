import pixelmatch from "pixelmatch";

// 두 화면 캡처의 PNG 픽셀과 렌더링 값 JSON을 비교해 변경 목록과 마크다운 보고를 만듭니다.

export interface RawImage {
  width: number;
  height: number;
  pixels: Uint8Array;
}

export interface ImageSize {
  width: number;
  height: number;
}

export type PixelDiff =
  | { kind: "same"; totalPixels: number }
  | { kind: "changed"; diffPixels: number; totalPixels: number; diffImage: RawImage }
  | { kind: "sizeChanged"; beforeSize: ImageSize; afterSize: ImageSize; diffPixels: number; diffImage: RawImage }
  | { kind: "missingPng" };

export type JsonDiff = "same" | "changed" | "missing";

export interface ScreenArtifacts {
  png: RawImage | null;
  jsonText: string | null;
}

export interface ChangedScreen {
  name: string;
  pixelDiff: PixelDiff;
  jsonDiff: JsonDiff;
  diffFileName: string | null;
}

export interface ComparisonSummary {
  beforeLabel: string;
  afterLabel: string;
  diffDirectory: string;
  totalCount: number;
  unchangedCount: number;
  changed: ChangedScreen[];
  added: string[];
  removed: string[];
}

export interface ScreenComparisonBundle {
  summary: ComparisonSummary;
  diffImages: Map<string, RawImage>;
}

const PIXELMATCH_THRESHOLD = 0.1;

function paddedPixelsOf(image: RawImage, targetWidth: number, targetHeight: number): Uint8Array {
  const output = new Uint8Array(targetWidth * targetHeight * 4);
  for (let row = 0; row < image.height; row += 1) {
    const sourceStart = row * image.width * 4;
    const sourceEnd = sourceStart + image.width * 4;
    const targetStart = row * targetWidth * 4;
    output.set(image.pixels.subarray(sourceStart, sourceEnd), targetStart);
  }
  return output;
}

export function pixelDiffOf(before: RawImage | null, after: RawImage | null): PixelDiff {
  if (!before || !after) return { kind: "missingPng" };

  if (before.width !== after.width || before.height !== after.height) {
    const width = Math.max(before.width, after.width);
    const height = Math.max(before.height, after.height);
    const beforePadded = paddedPixelsOf(before, width, height);
    const afterPadded = paddedPixelsOf(after, width, height);
    const diffPixelsBuffer = new Uint8Array(width * height * 4);
    const diffPixels = pixelmatch(beforePadded, afterPadded, diffPixelsBuffer, width, height, {
      threshold: PIXELMATCH_THRESHOLD,
    });
    return {
      kind: "sizeChanged",
      beforeSize: { width: before.width, height: before.height },
      afterSize: { width: after.width, height: after.height },
      diffPixels,
      diffImage: { width, height, pixels: diffPixelsBuffer },
    };
  }

  const totalPixels = before.width * before.height;
  const diffPixelsBuffer = new Uint8Array(totalPixels * 4);
  const diffPixels = pixelmatch(before.pixels, after.pixels, diffPixelsBuffer, before.width, before.height, {
    threshold: PIXELMATCH_THRESHOLD,
  });

  if (diffPixels === 0) {
    return { kind: "same", totalPixels };
  }
  return {
    kind: "changed",
    diffPixels,
    totalPixels,
    diffImage: { width: before.width, height: before.height, pixels: diffPixelsBuffer },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// vanilla-extract 해시 클래스 이름은 스타일 위치 변경만으로도 달라지므로 JSON 비교에서 뺍니다.
function comparableDumpOf(parsed: unknown): unknown {
  if (!isRecord(parsed) || !Array.isArray(parsed.controls)) return parsed;
  const controls = parsed.controls.map((control) => {
    if (!isRecord(control)) return control;
    const withoutClassName: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(control)) {
      if (key !== "cls") withoutClassName[key] = value;
    }
    return withoutClassName;
  });
  return { ...parsed, controls };
}

function canonicalJsonOf(rawText: string): string {
  try {
    return JSON.stringify(comparableDumpOf(JSON.parse(rawText)));
  } catch {
    return rawText;
  }
}

export function jsonDiffOf(beforeText: string | null, afterText: string | null): JsonDiff {
  if (beforeText === null || afterText === null) return "missing";
  return canonicalJsonOf(beforeText) === canonicalJsonOf(afterText) ? "same" : "changed";
}

function isPixelChanged(pixelDiff: PixelDiff): boolean {
  return pixelDiff.kind === "changed" || pixelDiff.kind === "sizeChanged";
}

export function comparisonBundleFrom(
  beforeScreens: ReadonlyMap<string, ScreenArtifacts>,
  afterScreens: ReadonlyMap<string, ScreenArtifacts>,
  labels: { beforeLabel: string; afterLabel: string; diffDirectory: string },
): ScreenComparisonBundle {
  const allNames = [...new Set([...beforeScreens.keys(), ...afterScreens.keys()])].sort();
  const changed: ChangedScreen[] = [];
  const added: string[] = [];
  const removed: string[] = [];
  const diffImages = new Map<string, RawImage>();
  let unchangedCount = 0;

  for (const name of allNames) {
    const before = beforeScreens.get(name);
    const after = afterScreens.get(name);
    if (!before && after) {
      added.push(name);
      continue;
    }
    if (before && !after) {
      removed.push(name);
      continue;
    }
    if (!before || !after) continue;

    const pixelDiff = pixelDiffOf(before.png, after.png);
    const jsonDiff = jsonDiffOf(before.jsonText, after.jsonText);
    const hasPixelChange = isPixelChanged(pixelDiff);
    const hasJsonChange = jsonDiff === "changed";

    if (!hasPixelChange && !hasJsonChange) {
      unchangedCount += 1;
      continue;
    }

    let diffFileName: string | null = null;
    if (pixelDiff.kind === "changed" || pixelDiff.kind === "sizeChanged") {
      diffFileName = `${name}.png`;
      diffImages.set(diffFileName, pixelDiff.diffImage);
    }

    changed.push({
      name,
      pixelDiff,
      jsonDiff,
      diffFileName,
    });
  }

  return {
    summary: {
      beforeLabel: labels.beforeLabel,
      afterLabel: labels.afterLabel,
      diffDirectory: labels.diffDirectory,
      totalCount: allNames.length,
      unchangedCount,
      changed,
      added,
      removed,
    },
    diffImages,
  };
}

function changeKindLabelOf(pixelDiff: PixelDiff, jsonDiff: JsonDiff): string {
  const pixelChanged = isPixelChanged(pixelDiff);
  const jsonChanged = jsonDiff === "changed";
  if (pixelChanged && jsonChanged) return "픽셀과 렌더링 값";
  if (pixelChanged) return "픽셀만";
  return "렌더링 값만";
}

function pixelCellOf(pixelDiff: PixelDiff): string {
  switch (pixelDiff.kind) {
    case "same":
      return "0px (0.00%)";
    case "changed": {
      const ratio = ((pixelDiff.diffPixels / pixelDiff.totalPixels) * 100).toFixed(2);
      return `${pixelDiff.diffPixels.toLocaleString("en-US")}px (${ratio}%)`;
    }
    case "sizeChanged":
      return `크기 변경 (${pixelDiff.beforeSize.width}x${pixelDiff.beforeSize.height} -> ${pixelDiff.afterSize.width}x${pixelDiff.afterSize.height})`;
    case "missingPng":
      return "PNG 없음";
    default: {
      const exhaustive: never = pixelDiff;
      return String(exhaustive);
    }
  }
}

function jsonCellOf(jsonDiff: JsonDiff): string {
  switch (jsonDiff) {
    case "same":
      return "동일";
    case "changed":
      return "변경";
    case "missing":
      return "없음";
    default: {
      const exhaustive: never = jsonDiff;
      return String(exhaustive);
    }
  }
}

export function compareMarkdownOf(summary: ComparisonSummary): string {
  if (summary.changed.length === 0 && summary.added.length === 0 && summary.removed.length === 0) {
    return `달라진 화면이 없습니다 (비교한 화면 ${summary.totalCount}개).\n`;
  }

  const lines = [
    `### 화면 캡처 비교 (${summary.beforeLabel} -> ${summary.afterLabel})`,
    "",
    `비교한 화면 ${summary.totalCount}개 (동일 ${summary.unchangedCount}개, 변경 ${summary.changed.length}개, 추가됨 ${summary.added.length}개, 없어짐 ${summary.removed.length}개)`,
  ];

  if (summary.changed.length > 0) {
    const hasDiffImages = summary.changed.some((item) => item.diffFileName !== null);
    if (hasDiffImages) {
      lines.push("", `차이 그림 폴더: \`${summary.diffDirectory}\``);
    }
    lines.push(
      "",
      "| 화면 | 변경 구분 | 다른 픽셀 | 렌더링 값 JSON | 차이 그림 |",
      "| --- | --- | ---: | --- | --- |",
      ...summary.changed.map(
        (item) =>
          `| ${item.name} | ${changeKindLabelOf(item.pixelDiff, item.jsonDiff)} | ${pixelCellOf(item.pixelDiff)} | ${jsonCellOf(item.jsonDiff)} | ${item.diffFileName ?? "없음"} |`,
      ),
    );
  }

  if (summary.added.length > 0) {
    lines.push("", `#### 추가됨 (${summary.added.length}개)`, "", ...summary.added.map((name) => `- ${name}`));
  }

  if (summary.removed.length > 0) {
    lines.push("", `#### 없어짐 (${summary.removed.length}개)`, "", ...summary.removed.map((name) => `- ${name}`));
  }

  return `${lines.join("\n")}\n`;
}
