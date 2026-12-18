import type { Meta, StoryObj } from "@storybook/react-webpack5";
import { expect, within } from "storybook/test";
import { vars } from "@/shared/styles/tokens.css";
import * as styles from "./Tokens.stories.css";

interface TokenEntry {
  readonly label: string;
  readonly value: string;
}

const roleColorTokens: readonly TokenEntry[] = [
  { label: "bg.canvas", value: vars.color.bg.canvas },
  { label: "bg.surface", value: vars.color.bg.surface },
  { label: "bg.brandSolid", value: vars.color.bg.brandSolid },
  { label: "bg.neutralWeak", value: vars.color.bg.neutralWeak },
  { label: "bg.disabled", value: vars.color.bg.disabled },
  { label: "fg.default", value: vars.color.fg.default },
  { label: "fg.muted", value: vars.color.fg.muted },
  { label: "fg.onBrand", value: vars.color.fg.onBrand },
  { label: "fg.onNeutral", value: vars.color.fg.onNeutral },
  { label: "fg.disabled", value: vars.color.fg.disabled },
  { label: "fg.error", value: vars.color.fg.error },
  { label: "stroke.default", value: vars.color.stroke.default },
  { label: "stroke.focus", value: vars.color.stroke.focus },
];

const spaceTokens: readonly TokenEntry[] = [
  { label: "space[4]", value: vars.space[4] },
  { label: "space[6]", value: vars.space[6] },
  { label: "space[8]", value: vars.space[8] },
  { label: "space[10]", value: vars.space[10] },
  { label: "space[12]", value: vars.space[12] },
  { label: "space[14]", value: vars.space[14] },
  { label: "space[16]", value: vars.space[16] },
  { label: "space[18]", value: vars.space[18] },
  { label: "space[20]", value: vars.space[20] },
  { label: "space[24]", value: vars.space[24] },
  { label: "space[32]", value: vars.space[32] },
];

const radiusTokens: readonly TokenEntry[] = [
  { label: "4", value: vars.radius[4] },
  { label: "6", value: vars.radius[6] },
  { label: "8", value: vars.radius[8] },
  { label: "10", value: vars.radius[10] },
  { label: "12", value: vars.radius[12] },
  { label: "14", value: vars.radius[14] },
  { label: "16", value: vars.radius[16] },
  { label: "20", value: vars.radius[20] },
  { label: "24", value: vars.radius[24] },
  { label: "28", value: vars.radius[28] },
  { label: "full", value: vars.radius.full },
];

function TokenCatalog() {
  return (
    <div className={styles.page}>
      <section className={styles.section}>
        <h2 className={styles.heading}>역할 색 토큰</h2>
        <div className={styles.colorGrid}>
          {roleColorTokens.map((token) => (
            <div key={token.label} className={styles.colorRow}>
              <span className={styles.colorSwatch} style={{ backgroundColor: token.value }} />
              <span className={styles.tokenLabel}>{token.label}</span>
            </div>
          ))}
        </div>
      </section>

      <section className={styles.section}>
        <h2 className={styles.heading}>간격 토큰</h2>
        <div className={styles.spaceGrid}>
          {spaceTokens.map((token) => (
            <div key={token.label} className={styles.spaceRow}>
              <span className={styles.spaceName}>{token.label}</span>
              <span className={styles.spaceBar} style={{ width: token.value }} />
            </div>
          ))}
        </div>
      </section>

      <section className={styles.section}>
        <h2 className={styles.heading}>모서리 토큰</h2>
        <div className={styles.radiusGrid}>
          {radiusTokens.map((token) => (
            <div key={token.label} className={styles.radiusItem}>
              <span className={styles.radiusBox} style={{ borderRadius: token.value }} />
              <span className={styles.radiusName}>{token.label}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

const meta = {
  title: "Shared/Tokens",
  component: TokenCatalog,
  tags: ["autodocs"],
  parameters: {
    layout: "fullscreen",
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(canvas.getByRole("heading", { level: 2, name: "역할 색 토큰" })).toBeVisible();
    await expect(canvas.getByRole("heading", { level: 2, name: "간격 토큰" })).toBeVisible();
    await expect(canvas.getByRole("heading", { level: 2, name: "모서리 토큰" })).toBeVisible();
  },
} satisfies Meta<typeof TokenCatalog>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};
