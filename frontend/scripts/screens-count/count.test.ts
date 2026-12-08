import { describe, expect, it } from "@jest/globals";
import {
  countMarkdownOf,
  hexColorOf,
  isGrayFill,
  isRedFill,
  screenCountsFrom,
  type NamedScreenDump,
  type ScreenControl,
} from "./count";

function controlOf(overrides: Partial<ScreenControl>): ScreenControl {
  return {
    tag: "button",
    role: null,
    text: "확인",
    label: null,
    w: 120,
    h: 48,
    radius: "8px",
    fontSize: "14px",
    fontWeight: "600",
    lineHeight: "20px",
    bg: "rgb(232, 82, 63)",
    color: "rgb(255, 255, 255)",
    border: "0px none rgb(255, 255, 255)",
    outline: "",
    padding: "0px 16px",
    shadow: "",
    disabled: false,
    cls: "",
    ...overrides,
  };
}

function screenOf(
  name: string,
  controls: ScreenControl[],
  texts: Record<string, number> = { "14px/600": 1 },
  colors: Record<string, number> = { "rgb(21, 21, 21)": 1 },
): NamedScreenDump {
  return {
    name,
    dump: {
      fontFamily: "sans-serif",
      bodyBg: "rgb(255, 255, 255)",
      controls,
      texts,
      colors,
      boxes: [],
    },
  };
}

describe("screens-count 순수 계산", () => {
  it("색상 역할과 16진수 변환을 판별한다", () => {
    expect(hexColorOf("rgb(232, 82, 63)")).toBe("#E8523F");
    expect(hexColorOf("rgba(0, 0, 0, 0)")).toBe("rgba(0, 0, 0, 0)");
    expect(isRedFill("rgb(232, 82, 63)")).toBe(true);
    expect(isRedFill("rgb(232, 83, 63)")).toBe(true);
    expect(isRedFill("rgb(240, 236, 231)")).toBe(false);
    expect(isGrayFill("rgb(240, 236, 231)")).toBe(true);
    expect(isGrayFill("rgb(240, 239, 236)")).toBe(true);
    expect(isGrayFill("rgb(255, 255, 255)")).toBe(false);
    expect(isGrayFill("rgba(0, 0, 0, 0)")).toBe(false);
  });

  it("주요 버튼, 보조 버튼, 다이얼로그, 이름 입력창과 글자 크기, 글자 색 가짓수를 센다", () => {
    const screens: NamedScreenDump[] = [
      screenOf(
        "01-dialog",
        [
          controlOf({ text: "저장", bg: "rgb(232, 82, 63)", h: 48, radius: "8px" }),
          controlOf({ text: "취소", bg: "rgb(240, 236, 231)", color: "rgb(89, 85, 79)", h: 48, radius: "8px" }),
          // 비활성 버튼과 탭 버튼은 주요/보조 버튼 수에 포함하지 않는다.
          controlOf({ text: "비활성", bg: "rgb(232, 228, 224)", disabled: true }),
          controlOf({ text: "그룹 탭", role: "tab", bg: "rgb(232, 83, 63)", h: 37, radius: "20px" }),
          controlOf({ tag: "dialog", text: "", bg: "rgb(250, 249, 247)", radius: "14px", w: 326, h: 180 }),
          // 검색바 input은 테두리가 없어 이름 입력창에 포함되지 않는다.
          controlOf({
            tag: "input",
            text: "",
            w: 214,
            h: 56,
            radius: "0px",
            bg: "rgba(0, 0, 0, 0)",
            border: "0px none rgb(21, 21, 21)",
          }),
          controlOf({
            tag: "input",
            text: "",
            w: 278,
            h: 48,
            radius: "12px",
            fontSize: "16px",
            bg: "rgb(255, 255, 255)",
            border: "1px solid rgb(232, 228, 223)",
          }),
        ],
        { "14px/600": 2, "16px/400": 1 },
        { "rgb(21, 21, 21)": 2, "rgb(255, 255, 255)": 1 },
      ),
      screenOf(
        "02-delete",
        [
          controlOf({ text: "삭제", bg: "rgb(232, 83, 63)", h: 50, radius: "12px", fontWeight: "700" }),
          controlOf({ text: "로그아웃", bg: "rgb(232, 82, 63)", h: 48, radius: "8px" }),
          controlOf({ tag: "dialog", text: "", bg: "rgb(255, 255, 255)", radius: "24px", w: 334, h: 206 }),
        ],
        { "14px/700": 1, "20px/700": 1 },
        { "rgb(21, 21, 21)": 1, "rgb(232, 83, 63)": 1 },
      ),
    ];

    const counts = screenCountsFrom(screens);

    expect(counts.screenCount).toBe(2);
    expect(counts.primaryButtons).toHaveLength(2);
    expect(counts.primaryButtons[0]?.screens).toEqual(["01-dialog", "02-delete"]);
    expect(counts.secondaryButtons).toHaveLength(1);
    expect(counts.dialogShells).toHaveLength(2);
    expect(counts.nameInputs).toHaveLength(1);
    expect(counts.fontSizes).toEqual(["14px", "16px", "20px"]);
    expect(counts.textColors).toHaveLength(3);

    const markdown = countMarkdownOf(counts, "test-run");
    expect(markdown).toContain("| 주요 버튼(빨강 채움) 모양 수 | 2개 |");
    expect(markdown).toContain("| 다이얼로그 껍데기 모양 수 | 2개 |");
    expect(markdown).toContain("01-dialog, 02-delete");
  });

  it("버튼 모양이 하나로 통일되면 모양 수가 1로 줄어든다", () => {
    const unified = controlOf({ text: "확인", bg: "rgb(232, 82, 63)", h: 48, radius: "12px", fontWeight: "700" });
    const counts = screenCountsFrom([
      screenOf("01-first", [unified]),
      screenOf("02-second", [{ ...unified, text: "삭제" }]),
    ]);

    expect(counts.primaryButtons).toHaveLength(1);
    expect(counts.primaryButtons[0]?.screens).toEqual(["01-first", "02-second"]);
  });
});
