import { describe, expect, it } from "@jest/globals";
import { compareMarkdownOf, comparisonBundleFrom, type RawImage, type ScreenArtifacts } from "./compare";

function solidImageOf(width: number, height: number, color: [number, number, number, number]): RawImage {
  const pixels = new Uint8Array(width * height * 4);
  for (let offset = 0; offset < pixels.length; offset += 4) {
    pixels[offset] = color[0];
    pixels[offset + 1] = color[1];
    pixels[offset + 2] = color[2];
    pixels[offset + 3] = color[3];
  }
  return { width, height, pixels };
}

function imageWithChangedPixelOf(
  base: RawImage,
  pixelIndex: number,
  color: [number, number, number, number],
): RawImage {
  const pixels = new Uint8Array(base.pixels);
  const offset = pixelIndex * 4;
  pixels[offset] = color[0];
  pixels[offset + 1] = color[1];
  pixels[offset + 2] = color[2];
  pixels[offset + 3] = color[3];
  return { width: base.width, height: base.height, pixels };
}

describe("screens-compare 순수 비교", () => {
  const labels = {
    beforeLabel: "before",
    afterLabel: "after",
    diffDirectory: "visual-results/screens-diff/before-vs-after",
  };

  it("모든 화면이 같으면 달라진 화면이 없다고 한 줄로 알린다", () => {
    const white = solidImageOf(4, 4, [255, 255, 255, 255]);
    const before = new Map<string, ScreenArtifacts>([["01-home", { png: white, jsonText: '{"a":1}' }]]);
    const after = new Map<string, ScreenArtifacts>([["01-home", { png: white, jsonText: '{ "a": 1 }' }]]);

    const bundle = comparisonBundleFrom(before, after, labels);

    expect(bundle.summary.changed).toHaveLength(0);
    expect(bundle.diffImages.size).toBe(0);
    expect(compareMarkdownOf(bundle.summary)).toBe("달라진 화면이 없습니다 (비교한 화면 1개).\n");
  });

  it("controls의 cls만 다른 두 캡처는 동일로 본다", () => {
    const white = solidImageOf(4, 4, [255, 255, 255, 255]);
    const beforeDump = JSON.stringify({
      controls: [{ tag: "button", text: "저장", h: 48, cls: "button_primary__abc123" }],
    });
    const afterDump = JSON.stringify({
      controls: [{ tag: "button", text: "저장", h: 48, cls: "button_primary__xyz999" }],
    });
    const before = new Map<string, ScreenArtifacts>([["01-home", { png: white, jsonText: beforeDump }]]);
    const after = new Map<string, ScreenArtifacts>([["01-home", { png: white, jsonText: afterDump }]]);

    const bundle = comparisonBundleFrom(before, after, labels);

    expect(bundle.summary.changed).toHaveLength(0);
    expect(bundle.summary.unchangedCount).toBe(1);
    expect(compareMarkdownOf(bundle.summary)).toBe("달라진 화면이 없습니다 (비교한 화면 1개).\n");
  });

  it("픽셀만 변경, JSON만 변경, 둘 다 변경, 추가됨, 없어짐을 나누어 보고한다", () => {
    const white = solidImageOf(4, 4, [255, 255, 255, 255]);
    const dotted = imageWithChangedPixelOf(white, 0, [232, 82, 63, 255]);
    const taller = solidImageOf(4, 6, [255, 255, 255, 255]);

    const before = new Map<string, ScreenArtifacts>([
      ["01-pixel-only", { png: white, jsonText: '{"radius":"8px"}' }],
      ["02-json-only", { png: white, jsonText: '{"radius":"8px"}' }],
      ["03-both", { png: white, jsonText: '{"radius":"8px"}' }],
      ["04-size", { png: white, jsonText: '{"h":4}' }],
      ["05-removed", { png: white, jsonText: "{}" }],
    ]);

    const after = new Map<string, ScreenArtifacts>([
      ["01-pixel-only", { png: dotted, jsonText: '{"radius":"8px"}' }],
      ["02-json-only", { png: white, jsonText: '{"radius":"12px"}' }],
      ["03-both", { png: dotted, jsonText: '{"radius":"12px"}' }],
      ["04-size", { png: taller, jsonText: '{"h":4}' }],
      ["06-added", { png: white, jsonText: "{}" }],
    ]);

    const bundle = comparisonBundleFrom(before, after, labels);
    const markdown = compareMarkdownOf(bundle.summary);

    expect(bundle.summary.changed.map((item) => item.name)).toEqual([
      "01-pixel-only",
      "02-json-only",
      "03-both",
      "04-size",
    ]);
    expect(bundle.summary.added).toEqual(["06-added"]);
    expect(bundle.summary.removed).toEqual(["05-removed"]);
    expect([...bundle.diffImages.keys()]).toEqual(["01-pixel-only.png", "03-both.png", "04-size.png"]);

    expect(markdown).toContain("| 01-pixel-only | 픽셀만 | 1px (6.25%) | 동일 | 01-pixel-only.png |");
    expect(markdown).toContain("| 02-json-only | 렌더링 값만 | 0px (0.00%) | 변경 | 없음 |");
    expect(markdown).toContain("| 03-both | 픽셀과 렌더링 값 | 1px (6.25%) | 변경 | 03-both.png |");
    expect(markdown).toContain("| 04-size | 픽셀만 | 크기 변경 (4x4 -> 4x6) | 동일 | 04-size.png |");
    expect(markdown).toContain("#### 추가됨 (1개)");
    expect(markdown).toContain("- 06-added");
    expect(markdown).toContain("#### 없어짐 (1개)");
    expect(markdown).toContain("- 05-removed");
  });

  it("색 채널이 1만 달라져도 안티앨리어싱 경계까지 픽셀 변경으로 잡는다", () => {
    const brandBlock = solidImageOf(4, 4, [0xe8, 0x52, 0x3f, 255]);
    const liveBusBlock = solidImageOf(4, 4, [0xe8, 0x53, 0x3f, 255]);
    const solidBundle = comparisonBundleFrom(
      new Map<string, ScreenArtifacts>([["01-solid", { png: brandBlock, jsonText: "{}" }]]),
      new Map<string, ScreenArtifacts>([["01-solid", { png: liveBusBlock, jsonText: "{}" }]]),
      labels,
    );

    expect(solidBundle.summary.changed).toHaveLength(1);
    expect(solidBundle.summary.changed[0]?.pixelDiff).toMatchObject({ kind: "changed", diffPixels: 16 });

    const edgeImageOf = (lineColor: [number, number, number, number]): RawImage => {
      const width = 8;
      const height = 8;
      const pixels = new Uint8Array(width * height * 4);
      for (let row = 0; row < height; row += 1) {
        const rowColor: [number, number, number, number] =
          row < 3 ? [255, 255, 255, 255] : row === 3 ? lineColor : [0, 0, 0, 255];
        for (let column = 0; column < width; column += 1) {
          const offset = (row * width + column) * 4;
          pixels[offset] = rowColor[0];
          pixels[offset + 1] = rowColor[1];
          pixels[offset + 2] = rowColor[2];
          pixels[offset + 3] = rowColor[3];
        }
      }
      return { width, height, pixels };
    };

    const edgeBundle = comparisonBundleFrom(
      new Map<string, ScreenArtifacts>([["02-edge", { png: edgeImageOf([0xe8, 0x52, 0x3f, 255]), jsonText: "{}" }]]),
      new Map<string, ScreenArtifacts>([["02-edge", { png: edgeImageOf([0xe8, 0x53, 0x3f, 255]), jsonText: "{}" }]]),
      labels,
    );

    expect(edgeBundle.summary.changed).toHaveLength(1);
    expect(edgeBundle.summary.changed[0]?.pixelDiff).toMatchObject({ kind: "changed", diffPixels: 8 });
  });
});
