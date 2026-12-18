import { style } from "@vanilla-extract/css";
import { vars } from "@/shared/styles/tokens.css";

export const page = style({
  display: "flex",
  flexDirection: "column",
  gap: vars.space[12],
  padding: vars.space[12],
  background: vars.color.bg.canvas,
  color: vars.color.fg.default,
  fontFamily: "'Noto Sans KR', sans-serif",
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

export const colorGrid = style({
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: vars.space[6],
});

export const colorRow = style({
  display: "flex",
  alignItems: "center",
  gap: vars.space[8],
  padding: vars.space[6],
  borderRadius: vars.radius[8],
  background: vars.color.bg.surface,
  border: `1px solid ${vars.color.stroke.default}`,
  minWidth: 0,
});

export const colorSwatch = style({
  width: 20,
  height: 20,
  flexShrink: 0,
  borderRadius: vars.radius[4],
  border: `1px solid ${vars.color.stroke.default}`,
});

export const tokenLabel = style({
  fontSize: 11,
  fontWeight: 500,
  color: vars.color.fg.default,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

export const spaceGrid = style({
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: vars.space[4],
});

export const spaceRow = style({
  display: "flex",
  alignItems: "center",
  gap: vars.space[8],
  padding: `${vars.space[4]} ${vars.space[6]}`,
  borderRadius: vars.radius[6],
  background: vars.color.bg.surface,
  border: `1px solid ${vars.color.stroke.default}`,
});

export const spaceName = style({
  width: 56,
  flexShrink: 0,
  fontSize: 11,
  fontWeight: 500,
  color: vars.color.fg.muted,
});

export const spaceBar = style({
  height: 10,
  borderRadius: vars.radius[4],
  background: vars.color.bg.brandSolid,
});

export const radiusGrid = style({
  display: "grid",
  gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
  gap: vars.space[6],
});

export const radiusItem = style({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: vars.space[4],
  padding: vars.space[6],
  borderRadius: vars.radius[8],
  background: vars.color.bg.surface,
  border: `1px solid ${vars.color.stroke.default}`,
});

export const radiusBox = style({
  width: 44,
  height: 24,
  background: vars.color.bg.neutralWeak,
  border: `1px solid ${vars.color.stroke.focus}`,
});

export const radiusName = style({
  fontSize: 11,
  fontWeight: 500,
  color: vars.color.fg.muted,
});
