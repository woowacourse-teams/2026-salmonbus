import { createGlobalTheme } from "@vanilla-extract/css";
import { palette, type PaletteColor } from "./palette";

const roleColors = {
  bg: {
    canvas: palette.warmGray[50],
    surface: palette.gray[0],
    brandSolid: palette.red[500],
    neutralWeak: palette.warmGray[110],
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
