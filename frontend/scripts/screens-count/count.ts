// 캡처 JSON 목록에서 버튼, 다이얼로그, 입력창 모양 수와 글자 크기, 글자 색 가짓수를 집계합니다.

export interface ScreenControl {
  tag: string;
  role: string | null;
  text: string;
  label: string | null;
  w: number;
  h: number;
  radius: string;
  fontSize: string;
  fontWeight: string;
  lineHeight: string;
  bg: string;
  color: string;
  border: string;
  outline: string;
  padding: string;
  shadow: string;
  disabled: boolean;
  cls: string;
}

export interface ScreenBox {
  tag: string;
  w: number;
  h: number;
  radius: string;
  bg: string;
  border: string;
  outline: string;
  shadow: string;
  padding: string;
}

export interface ScreenDump {
  fontFamily: string;
  bodyBg: string;
  controls: ScreenControl[];
  texts: Record<string, number>;
  colors: Record<string, number>;
  boxes: ScreenBox[];
}

export interface NamedScreenDump {
  name: string;
  dump: ScreenDump;
}

export type ShapeCategory = "primaryButton" | "secondaryButton" | "dialogShell" | "nameInput";

export interface ShapeGroup {
  category: ShapeCategory;
  key: string;
  summary: string;
  screens: string[];
  occurrenceCount: number;
}

export interface ScreenCounts {
  screenCount: number;
  primaryButtons: ShapeGroup[];
  secondaryButtons: ShapeGroup[];
  dialogShells: ShapeGroup[];
  nameInputs: ShapeGroup[];
  fontSizes: string[];
  textColors: string[];
}

interface RgbColor {
  red: number;
  green: number;
  blue: number;
  alpha: number;
}

const RGB_PATTERN =
  /^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)(?:\s*,\s*(\d+(?:\.\d+)?))?\s*\)$/;
const BORDER_PATTERN = /^(\d+(?:\.\d+)?)px\s+(\S+)\s+(.+)$/;

const CATEGORY_LABELS: Record<ShapeCategory, string> = {
  primaryButton: "주요 버튼(빨강 채움)",
  secondaryButton: "보조 버튼(회색 채움)",
  dialogShell: "다이얼로그 껍데기",
  nameInput: "이름 입력창",
};

export function rgbColorOf(cssColor: string): RgbColor | null {
  const match = RGB_PATTERN.exec(cssColor.trim());
  if (!match) return null;
  const red = Number(match[1]);
  const green = Number(match[2]);
  const blue = Number(match[3]);
  const alpha = match[4] === undefined ? 1 : Number(match[4]);
  if ([red, green, blue, alpha].some((value) => Number.isNaN(value))) return null;
  return { red, green, blue, alpha };
}

function hexByteOf(channel: number): string {
  return Math.round(Math.max(0, Math.min(255, channel)))
    .toString(16)
    .toUpperCase()
    .padStart(2, "0");
}

export function hexColorOf(cssColor: string): string {
  const parsed = rgbColorOf(cssColor);
  if (!parsed || parsed.alpha < 1) return cssColor.trim();
  return `#${hexByteOf(parsed.red)}${hexByteOf(parsed.green)}${hexByteOf(parsed.blue)}`;
}

// 브랜드 빨강이 통일되거나 소폭 조정되어도 주요 버튼으로 계속 잡히도록 역할 기준의 색상 범위로 판별합니다.
export function isRedFill(cssColor: string): boolean {
  const parsed = rgbColorOf(cssColor);
  if (!parsed || parsed.alpha < 1) return false;
  return parsed.red >= 180 && parsed.red - parsed.green >= 80 && parsed.red - parsed.blue >= 80;
}

// 흰색(255)과 투명 배경을 빼고 밝은 무채색 채움만 보조 버튼으로 고릅니다.
export function isGrayFill(cssColor: string): boolean {
  const parsed = rgbColorOf(cssColor);
  if (!parsed || parsed.alpha < 1) return false;
  const minChannel = Math.min(parsed.red, parsed.green, parsed.blue);
  const maxChannel = Math.max(parsed.red, parsed.green, parsed.blue);
  return minChannel >= 200 && maxChannel <= 248 && maxChannel - minChannel <= 15;
}

export function hasVisibleBorder(border: string): boolean {
  const match = BORDER_PATTERN.exec(border.trim());
  if (!match) return false;
  const width = Number(match[1]);
  const style = match[2];
  return width > 0 && style !== "none" && style !== "hidden";
}

function borderLabelOf(border: string): string {
  const match = BORDER_PATTERN.exec(border.trim());
  if (!match) return border.trim();
  const width = match[1];
  const style = match[2];
  const color = match[3] ?? "";
  return `${width}px ${style} ${hexColorOf(color)}`;
}

function isActionButton(control: ScreenControl): boolean {
  if (control.tag !== "button" && control.tag !== "a") return false;
  // 탭과 스위치는 역할이 다른 컨트롤이라 액션 버튼 집계에서 뺍니다.
  if (control.role === "tab" || control.role === "switch") return false;
  if (control.disabled) return false;
  return control.text.trim().length > 0 && control.h >= 28 && control.w >= 44;
}

function isPrimaryButton(control: ScreenControl): boolean {
  return isActionButton(control) && isRedFill(control.bg);
}

function isSecondaryButton(control: ScreenControl): boolean {
  return isActionButton(control) && isGrayFill(control.bg);
}

function isDialogShell(control: ScreenControl): boolean {
  return control.tag === "dialog";
}

// 검색창 input은 바깥 상자가 테두리를 그려 input 자체는 투명하고 테두리가 없습니다.
// 테두리가 있는 너비 60 초과 input만 이름 입력창으로 고릅니다.
function isNameInput(control: ScreenControl): boolean {
  return control.tag === "input" && control.w > 60 && hasVisibleBorder(control.border);
}

export function buttonShapeKeyOf(control: ScreenControl): string {
  return JSON.stringify([
    control.h,
    control.radius,
    control.fontSize,
    control.fontWeight,
    control.bg,
    control.color,
    control.border,
    control.disabled,
  ]);
}

export function dialogShapeKeyOf(control: ScreenControl): string {
  return JSON.stringify([control.radius, control.bg]);
}

export function inputShapeKeyOf(control: ScreenControl): string {
  return JSON.stringify([control.h, control.radius, control.fontSize, control.border, control.bg]);
}

function buttonSummaryOf(control: ScreenControl): string {
  const parts = [
    `높이 ${control.h}px`,
    `radius ${control.radius}`,
    `글자 ${control.fontSize}/${control.fontWeight}`,
    `배경 ${hexColorOf(control.bg)}`,
    `글자색 ${hexColorOf(control.color)}`,
  ];
  if (hasVisibleBorder(control.border)) {
    parts.push(`테두리 ${borderLabelOf(control.border)}`);
  }
  return parts.join(", ");
}

function dialogSummaryOf(control: ScreenControl): string {
  return `radius ${control.radius}, 배경 ${hexColorOf(control.bg)}`;
}

function inputSummaryOf(control: ScreenControl): string {
  return [
    `높이 ${control.h}px`,
    `radius ${control.radius}`,
    `글자 ${control.fontSize}`,
    `테두리 ${borderLabelOf(control.border)}`,
    `배경 ${hexColorOf(control.bg)}`,
  ].join(", ");
}

interface MutableGroup {
  category: ShapeCategory;
  key: string;
  summary: string;
  screens: Set<string>;
  occurrenceCount: number;
}

function groupsFrom(
  screens: readonly NamedScreenDump[],
  category: ShapeCategory,
  matches: (control: ScreenControl) => boolean,
  keyOf: (control: ScreenControl) => string,
  summaryOf: (control: ScreenControl) => string,
): ShapeGroup[] {
  const groups = new Map<string, MutableGroup>();

  for (const screen of screens) {
    for (const control of screen.dump.controls) {
      if (!matches(control)) continue;
      const key = keyOf(control);
      const existing = groups.get(key);
      if (existing) {
        existing.screens.add(screen.name);
        existing.occurrenceCount += 1;
      } else {
        groups.set(key, {
          category,
          key,
          summary: summaryOf(control),
          screens: new Set([screen.name]),
          occurrenceCount: 1,
        });
      }
    }
  }

  return [...groups.values()]
    .map((group) => ({
      category: group.category,
      key: group.key,
      summary: group.summary,
      screens: [...group.screens].sort(),
      occurrenceCount: group.occurrenceCount,
    }))
    .sort((left, right) => {
      const leftScreen = left.screens[0] ?? "";
      const rightScreen = right.screens[0] ?? "";
      return leftScreen.localeCompare(rightScreen) || left.summary.localeCompare(right.summary);
    });
}

function numericPixelOf(fontSize: string): number {
  const parsed = Number.parseFloat(fontSize);
  return Number.isNaN(parsed) ? Number.POSITIVE_INFINITY : parsed;
}

export function screenCountsFrom(screens: readonly NamedScreenDump[]): ScreenCounts {
  const fontSizeSet = new Set<string>();
  const textColorSet = new Set<string>();

  for (const screen of screens) {
    for (const typographyKey of Object.keys(screen.dump.texts)) {
      const [fontSize] = typographyKey.split("/");
      if (fontSize) fontSizeSet.add(fontSize);
    }
    for (const color of Object.keys(screen.dump.colors)) {
      textColorSet.add(color);
    }
  }

  return {
    screenCount: screens.length,
    primaryButtons: groupsFrom(screens, "primaryButton", isPrimaryButton, buttonShapeKeyOf, buttonSummaryOf),
    secondaryButtons: groupsFrom(screens, "secondaryButton", isSecondaryButton, buttonShapeKeyOf, buttonSummaryOf),
    dialogShells: groupsFrom(screens, "dialogShell", isDialogShell, dialogShapeKeyOf, dialogSummaryOf),
    nameInputs: groupsFrom(screens, "nameInput", isNameInput, inputShapeKeyOf, inputSummaryOf),
    fontSizes: [...fontSizeSet].sort(
      (left, right) => numericPixelOf(left) - numericPixelOf(right) || left.localeCompare(right),
    ),
    textColors: [...textColorSet].sort(),
  };
}

export function countMarkdownOf(counts: ScreenCounts, targetLabel: string): string {
  const summaryRows = [
    ["주요 버튼(빨강 채움) 모양 수", `${counts.primaryButtons.length}개`],
    ["보조 버튼(회색 채움) 모양 수", `${counts.secondaryButtons.length}개`],
    ["다이얼로그 껍데기 모양 수", `${counts.dialogShells.length}개`],
    ["이름 입력창 모양 수", `${counts.nameInputs.length}개`],
    ["글자 크기 가짓수", `${counts.fontSizes.length}개`],
    ["글자 색 가짓수", `${counts.textColors.length}개`],
  ];

  const allGroups = [
    ...counts.primaryButtons,
    ...counts.secondaryButtons,
    ...counts.dialogShells,
    ...counts.nameInputs,
  ];

  const lines = [
    `### 화면 캡처 집계 (${targetLabel}, 화면 ${counts.screenCount}개)`,
    "",
    "| 항목 | 값 |",
    "| --- | ---: |",
    ...summaryRows.map(([label, value]) => `| ${label} | ${value} |`),
    "",
    "| 구분 | 대표 값 | 나온 화면 |",
    "| --- | --- | --- |",
    ...allGroups.map(
      (group) => `| ${CATEGORY_LABELS[group.category]} | ${group.summary} | ${group.screens.join(", ")} |`,
    ),
  ];

  return `${lines.join("\n")}\n`;
}
