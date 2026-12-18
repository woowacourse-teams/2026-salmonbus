import type { Meta, StoryObj } from "@storybook/react-webpack5";
import { expect, within } from "storybook/test";
import { vars } from "@/shared/styles/tokens.css";
import * as styles from "./Tokens.stories.css";

const roleColorGroups = { bg: vars.color.bg, fg: vars.color.fg, stroke: vars.color.stroke };

const roleColorTokens = Object.entries(roleColorGroups).flatMap(([group, tokens]) =>
  Object.entries(tokens).map(([name, value]) => ({ label: `${group}.${name}`, value })),
);

const spaceTokens = Object.entries(vars.space).map(([step, value]) => ({ label: `space[${step}]`, value }));

const radiusTokens = Object.entries(vars.radius)
  .filter(([step]) => step === "full" || !Number.isNaN(Number(step)))
  .map(([step, value]) => ({ label: step, value }));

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
