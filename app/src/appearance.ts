export const accents = [
  { id: "blue", name: "Blue", color: "#4285f4" },
  { id: "violet", name: "Violet", color: "#8b5cf6" },
  { id: "teal", name: "Teal", color: "#14b8a6" },
  { id: "emerald", name: "Emerald", color: "#22c55e" },
  { id: "amber", name: "Amber", color: "#f59e0b" },
  { id: "rose", name: "Rose", color: "#f43f5e" },
] as const;

export type AccentId = (typeof accents)[number]["id"];

export const themeModes = ["system", "light", "dark"] as const;
export type ThemeMode = (typeof themeModes)[number];

export function isAccentId(value: unknown): value is AccentId {
  return typeof value === "string" && accents.some((accent) => accent.id === value);
}

export function isThemeMode(value: unknown): value is ThemeMode {
  return value === "system" || value === "light" || value === "dark";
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
  return luminance(color) > 0.33 ? "#17130a" : "#ffffff";
}

export function accentColor(id: AccentId) {
  return (accents.find((accent) => accent.id === id) ?? accents[0]).color;
}

export function applyAppearance(accent: AccentId, mode: ThemeMode, systemLight: boolean) {
  const resolved = mode === "system" ? (systemLight ? "light" : "dark") : mode;
  const root = document.documentElement;
  const dark = resolved === "dark";
  root.dataset.theme = resolved;
  root.dataset.themeMode = mode;
  root.style.colorScheme = resolved;
  const color = accentColor(accent);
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
    "--accent-selection": `rgba(${rgb}, ${dark ? 0.34 : 0.24})`,
  };
  for (const [name, value] of Object.entries(variables)) root.style.setProperty(name, value);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#121212" : "#f4f4f5");
}

const appearanceKey = "tnia.appearance.v1";

export function readLocalAppearance(): { accent?: AccentId; theme?: ThemeMode } {
  try {
    const saved = JSON.parse(localStorage.getItem(appearanceKey) ?? "null") as Record<string, unknown> | null;
    return {
      ...(isAccentId(saved?.accent) ? { accent: saved.accent } : {}),
      ...(isThemeMode(saved?.theme) ? { theme: saved.theme } : {}),
    };
  } catch {
    return {};
  }
}

export function writeLocalAppearance(accent: AccentId, theme: ThemeMode) {
  try {
    localStorage.setItem(appearanceKey, JSON.stringify({ accent, theme }));
  } catch {
    // The workspace copy in SQLite still persists the choice.
  }
}
