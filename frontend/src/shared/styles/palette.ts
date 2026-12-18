declare const paletteColorBrand: unique symbol;

export type PaletteColor = string & { readonly [paletteColorBrand]: true };

type BrandedPalette<T> = {
  readonly [Key in keyof T]: T[Key] extends string
    ? T[Key] & { readonly [paletteColorBrand]: true }
    : BrandedPalette<T[Key]>;
};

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

export const palette = paletteValues as BrandedPalette<typeof paletteValues>;
