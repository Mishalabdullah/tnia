import palettes from "./omarchy.json";

// Omarchy quattro, e39bb09e73a1b7a2eb7e9a7bcd5bd59112f3c10e, themes/*/colors.toml.
// Distributed with public/omarchy-LICENSE.txt. No network access at runtime.
export type SchemeId = keyof typeof palettes;
export const defaultTheme: SchemeId = "tokyo-night";
const schemeIds = Object.keys(palettes) as SchemeId[];
export const schemes = [defaultTheme, ...schemeIds.filter(id => id !== defaultTheme)].map(id => ({
  id,
  name: id === "rose-pine" ? "Rosé Pine" : id.replace(/-/g, " ").replace(/\b\w/g, char => char.toUpperCase()),
  ...palettes[id],
}));

export function schemeFor(id: SchemeId) {
  return palettes[id];
}

export function isScheme(value: unknown): value is SchemeId {
  return schemes.some(scheme => scheme.id === value);
}

export function restoreScheme(value: unknown): SchemeId {
  if (isScheme(value)) return value;
  return value === "light" ? "catppuccin-latte" : defaultTheme;
}

function channels(hex: string): [number, number, number] {
  const value = hex.replace("#", "");
  return [
    parseInt(value.slice(0, 2), 16),
    parseInt(value.slice(2, 4), 16),
    parseInt(value.slice(4, 6), 16),
  ];
}

function toHex(value: number) {
  return Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0");
}

function mix(from: string, to: string, amount: number) {
  const [r1, g1, b1] = channels(from);
  const [r2, g2, b2] = channels(to);
  return `#${toHex(r1 + (r2 - r1) * amount)}${toHex(g1 + (g2 - g1) * amount)}${toHex(b1 + (b2 - b1) * amount)}`;
}

function luminance(hex: string) {
  const [r, g, b] = channels(hex).map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Readable foreground for content placed on the solid accent color. */
export function accentInk(color: string) {
  return luminance(color) > 0.18 ? "#080808" : "#ffffff";
}

function schemeVariables(p: (typeof palettes)[SchemeId]) {
  const bg = p.background;
  const raised = mix(bg, p.lighter_background, 0.65);
  const text = p.foreground;
  const muted = mix(text, bg, 0.2);
  const readable = (color: string) => {
    const a = luminance(bg), b = luminance(color);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 4.5 ? color : mix(color, text, 0.6);
  };
  return {
    "--bg": bg, "--workspace-bg": bg, "--bg-raised": raised, "--sidebar-bg": p.dark_background,
    "--panel-bg": raised, "--panel-hover": p.lighter_background, "--surface-bg": raised,
    "--menu-bg": raised, "--modal-bg": bg, "--settings-side-bg": p.dark_background,
    "--input-bg": p.dark_background, "--code-bg": p.dark_background, "--table-head-bg": raised,
    "--composer-bg": raised, "--composer-solid": raised, "--user-bubble-bg": p.lighter_background,
    "--text": text, "--text-soft": text, "--text-strong": p.bright_foreground,
    "--muted": muted, "--sidebar-muted": muted, "--muted-dim": mix(text, bg, 0.34),
    "--success": readable(p.green), "--success-dot": p.green, "--danger": readable(p.red),
    "--notice-label": readable(p.yellow), "--notice-text": mix(p.yellow, text, 0.65),
    "--notice-line": `${p.yellow}44`, "--notice-bg": `${p.yellow}12`,
    "--active-bg": p.selection, "--border": `${text}21`, "--border-strong": `${text}42`,
    "--sidebar-glass": `linear-gradient(${p.dark_background}aa, ${bg}88)`,
    "--glass-tint": `linear-gradient(${raised}e6, ${bg}e6)`,
    "--composer-glass": `linear-gradient(${p.lighter_background}ee, ${raised}ee)`,
  };
}

export function panelPalette(mode: SchemeId) {
  const p = schemeFor(mode);
  const vars = schemeVariables(p);
  return {
    id: mode, mode: p.mode, background: p.background, bubble: p.lighter_background,
    foreground: p.foreground, strong: p.bright_foreground, muted: vars["--muted"], notice: vars["--notice-text"],
  };
}

export function applyAppearance(mode: SchemeId) {
  const palette = schemeFor(mode);
  const resolved = palette.mode;
  const root = document.documentElement;
  const dark = resolved === "dark";
  root.dataset.theme = resolved;
  root.dataset.themeMode = mode;
  root.style.colorScheme = resolved;
  const color = palette.accent;
  const [r, g, b] = channels(color);
  const rgb = `${r}, ${g}, ${b}`;
  const variables: Record<string, string> = {
    "--accent": color,
    "--accent-rgb": rgb,
    "--accent-ink": accentInk(color),
    "--accent-strong": dark ? mix(color, "#ffffff", 0.42) : mix(color, "#000000", 0.22),
    "--accent-strong-hover": dark ? mix(color, "#ffffff", 0.64) : mix(color, "#000000", 0.36),
    "--accent-wash": `rgba(${rgb}, ${dark ? 0.15 : 0.1})`,
    "--accent-wash-strong": `rgba(${rgb}, ${dark ? 0.24 : 0.17})`,
    "--accent-line": `rgba(${rgb}, ${dark ? 0.46 : 0.44})`,
    "--accent-glow": `rgba(${rgb}, ${dark ? 0.3 : 0.22})`,
    "--accent-selection": palette.selection,
    ...schemeVariables(palette),
  };
  for (const [name, value] of Object.entries(variables)) root.style.setProperty(name, value);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", palette.background);
}

const appearanceKey = "tnia.appearance.v1";

export function readLocalAppearance(): SchemeId | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(appearanceKey) ?? "null");
    if (saved?.theme) return restoreScheme(saved.theme);
  } catch {
    return undefined;
  }
}

export function writeLocalAppearance(theme: SchemeId) {
  try {
    localStorage.setItem(appearanceKey, JSON.stringify({ theme }));
  } catch {
    // The workspace copy in SQLite still persists the choice.
  }
}
