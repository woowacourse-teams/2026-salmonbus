import { style } from "@vanilla-extract/css";
import { vars } from "@/shared/styles/tokens.css";

export const page = style({
  display: "flex",
  flexDirection: "column",
  gap: vars.space[12],
  padding: vars.space[12],
  background: vars.color.bg.page,
  color: vars.color.fg.default,
  minHeight: "100%",
});

export const section = style({
  display: "flex",
  flexDirection: "column",
  gap: vars.space[6],
});

export const heading = style({
  margin: 0,
  fontSize: 13,
  fontWeight: 700,
  color: vars.color.fg.default,
});

const cell = style({
  background: vars.color.bg.surface,
  border: `1px solid ${vars.color.stroke.default}`,
});

const label = style({
  fontSize: 11,
  fontWeight: 500,
});

export const colorGrid = style({
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: vars.space[6],
});

export const colorRow = style([
  cell,
  {
    display: "flex",
    alignItems: "center",
    gap: vars.space[8],
    padding: vars.space[6],
    borderRadius: vars.radius[8],
    minWidth: 0,
  },
]);

export const colorSwatch = style({
  width: 20,
  height: 20,
  flexShrink: 0,
  borderRadius: vars.radius[4],
  border: `1px solid ${vars.color.stroke.default}`,
});

export const tokenLabel = style([
  label,
  {
    color: vars.color.fg.default,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
]);

export const spaceGrid = style({
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: vars.space[4],
});

export const spaceRow = style([
  cell,
  {
    display: "flex",
    alignItems: "center",
    gap: vars.space[8],
    padding: `${vars.space[4]} ${vars.space[6]}`,
    borderRadius: vars.radius[6],
  },
]);

export const spaceName = style([
  label,
  {
    width: 56,
    flexShrink: 0,
    color: vars.color.fg.muted,
  },
]);

export const spaceBar = style({
  height: 10,
  borderRadius: vars.radius[4],
  background: vars.color.bg.brand,
});

export const radiusGrid = style({
  display: "grid",
  gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
  gap: vars.space[6],
});

export const radiusItem = style([
  cell,
  {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: vars.space[4],
    padding: vars.space[4],
    borderRadius: vars.radius[8],
    minWidth: 0,
  },
]);

export const radiusBox = style({
  width: 72,
  height: 72,
  background: vars.color.bg.neutral,
  border: `1px solid ${vars.color.stroke.focus}`,
});

export const radiusName = style([
  label,
  {
    color: vars.color.fg.muted,
    maxWidth: "100%",
    overflowWrap: "anywhere",
    textAlign: "center",
  },
]);
