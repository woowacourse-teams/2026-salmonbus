import { createGlobalTheme } from "@vanilla-extract/css";

declare const paletteColorBrand: unique symbol;

type PaletteColor = string & { readonly [paletteColorBrand]: true };

type BrandedPalette<T> = {
  readonly [Key in keyof T]: T[Key] extends string ? T[Key] & PaletteColor : BrandedPalette<T[Key]>;
};

const HEX_COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/;

interface PaletteGroup {
  readonly [key: string]: string | PaletteGroup;
}

function brandPalette<T extends PaletteGroup>(values: T): BrandedPalette<T> {
  function validateGroup(group: PaletteGroup, pathPrefix: string): void {
    for (const [key, entry] of Object.entries(group)) {
      const tokenPath = pathPrefix ? `${pathPrefix}.${key}` : key;
      if (typeof entry === "string") {
        if (!HEX_COLOR_PATTERN.test(entry)) {
          throw new Error(
            `팔레트 색 값 형식이 올바르지 않습니다(${tokenPath}: "${entry}"). #으로 시작하는 6자리 16진수여야 합니다.`,
          );
        }
        continue;
      }
      validateGroup(entry, tokenPath);
    }
  }

  validateGroup(values, "");
  return values as BrandedPalette<T>;
}

const paletteValues = {
  gray: {
    0: "#FFFFFF",
    500: "#737373",
    600: "#6B6A6A",
    700: "#454545",
    900: "#151515",
    950: "#111111",
    1000: "#000000",
  },
  warmGray: {
    50: "#F7F7F5",
    100: "#EDEDEB",
    110: "#F0ECE7",
    150: "#E8E4E0",
    151: "#E8E4DF",
    180: "#E3E2DE",
    200: "#E2DFD8",
    250: "#D8D5CF",
    350: "#B8B4AC",
    450: "#8A8781",
    550: "#76716B",
    650: "#59554F",
  },
  coolGray: {
    50: "#F7F8FA",
    100: "#F2F4F6",
    350: "#AAB2BC",
    600: "#5B6472",
    850: "#292A2D",
  },
  red: {
    100: "#E9D7D5",
    400: "#B9655E",
    500: "#E8523F",
    501: "#E8533F",
    600: "#BA3529",
    700: "#7D352F",
  },
  amber: {
    100: "#EEE6C9",
    400: "#C3A34C",
    700: "#6D5B1D",
  },
  green: {
    100: "#DCE8DE",
    300: "#B3BBB2",
    500: "#6F9276",
    700: "#31573A",
  },
} as const;

const palette = brandPalette(paletteValues);

const roleColors = {
  bg: {
    page: palette.warmGray[50],
    surface: palette.gray[0],
    brand: palette.red[500],
    neutral: palette.warmGray[110],
    disabled: palette.warmGray[150],
  },
  fg: {
    default: palette.coolGray[850],
    muted: palette.gray[600],
    onBrand: palette.gray[0],
    onNeutral: palette.warmGray[650],
    disabled: palette.warmGray[550],
    error: palette.red[600],
  },
  stroke: {
    default: palette.warmGray[151],
    focus: palette.gray[700],
  },
} satisfies Record<string, Record<string, PaletteColor>>;

const seatColors = {
  high: { ring: palette.green[500], surface: palette.green[100], text: palette.green[700] },
  low: { ring: palette.amber[400], surface: palette.amber[100], text: palette.amber[700] },
  veryLow: { ring: palette.red[400], surface: palette.red[100], text: palette.red[700] },
  unavailable: { ring: palette.coolGray[350], surface: palette.warmGray[100], text: palette.gray[600] },
} satisfies Record<string, Record<string, PaletteColor>>;

const spaceScale = {
  4: "4px",
  6: "6px",
  8: "8px",
  10: "10px",
  12: "12px",
  14: "14px",
  16: "16px",
  18: "18px",
  20: "20px",
  24: "24px",
  32: "32px",
} as const;

const radiusScale = {
  4: "4px",
  6: "6px",
  8: "8px",
  10: "10px",
  12: "12px",
  14: "14px",
  16: "16px",
  20: "20px",
  24: "24px",
  28: "28px",
  full: "9999px",
} as const;

export const vars = createGlobalTheme(":root", {
  color: {
    ...roleColors,
    background: palette.warmGray[50],
    surface: palette.gray[0],
    cardBorder: palette.warmGray[250],
    ink: palette.gray[950],
    onInk: palette.gray[0],
    brand: palette.red[500],
    onBrand: palette.gray[0],
    textStrong: palette.gray[900],
    textBody: palette.gray[700],
    textSubtle: palette.gray[600],
    textMuted: palette.coolGray[600],
    iconMuted: palette.warmGray[450],
    faint: palette.coolGray[350],
    focusRing: palette.gray[700],

    axisLine: palette.warmGray[350],
    rowDivider: palette.warmGray[200],
    compactRowSurface: palette.coolGray[50],
    searchFieldSurface: palette.coolGray[100],
    pressedRowSurface: palette.coolGray[100],
    mutedChipSurface: palette.warmGray[100],
    forecastCardSurface: palette.warmGray[50],
    forecastCardBorder: palette.warmGray[180],
    noVehicleRing: palette.gray[1000],
    liveBus: palette.red[501],
    mapBus: "#E53D4D",
    mapStopName: "#24352B",
    routeSummary: {
      text: palette.gray[500],
      separator: palette.green[300],
    },
    currentLocation: "#3486F5",
    currentLocationHalo: "#3686F526",
    currentLocationBorder: "#3686F540",
    currentLocationShadow: "#163D7626",

    remainingSeat: {
      surface: palette.red[501],
      border: palette.red[501],
      label: palette.gray[0],
      value: palette.gray[0],
    },

    seat: seatColors,
  },
  space: spaceScale,
  font: {
    routeName: "21px",
    stopName: "15.5px",
    stopNameCompact: "13px",
    distance: "10px",
    arrivalTime: "12px",
    seat: "13.5px",
    tab: "14px",
    verdict: "11.5px",
    caption: "10.5px",
    cardNotice: "13.5px",
    boardNotice: "14px",
    remainingSeatLabel: "7px",
    remainingSeatValue: "11.5px",
  },
  leading: {
    stopName: "1.35",
  },
  tracking: {
    stopName: "-0.25px",
  },
  radius: {
    ...radiusScale,
    boardSheet: radiusScale[28],
    badge: radiusScale[4],
    control: radiusScale[10],
    forecastCard: radiusScale[10],
    seatBadge: radiusScale[12],
    remainingSeat: radiusScale[6],
    card: radiusScale[10],
    pill: radiusScale[16],
  },
  easing: {
    slide: "cubic-bezier(0.32, 0.72, 0, 1)",
  },
  duration: {
    fast: "150ms",
    base: "200ms",
    spring: "260ms",
    elastic: "340ms",
  },
  layout: {
    axisX: "61px",
    nameX: "83px",
    headHeight: "64px",
    compactHeight: "48px",
    ring: "12px",
    ringCompact: "10px",
  },
});
