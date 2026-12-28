export type ThemeId =
  | "system"
  | "light"
  | "dark"
  | "pokeball"
  | "pikachu"
  | "charizard"
  | "bulbasaur"
  | "blastoise"
  | "gengar"
  | "umbreon";

export interface ThemeOption {
  id: ThemeId;
  name: string;
  category: "Standard" | "Pokémon";
  description: string;
  swatches: [string, string, string];
}

export const THEME_OPTIONS: ThemeOption[] = [
  {
    id: "system",
    name: "System",
    category: "Standard",
    description: "Follows your device Light or Dark mode",
    swatches: ["#f8fafc", "#3b82f6", "#0f172a"],
  },
  {
    id: "light",
    name: "Light",
    category: "Standard",
    description: "Clean bright surface for daytime viewing",
    swatches: ["#f8fafc", "#2563eb", "#0f172a"],
  },
  {
    id: "dark",
    name: "Dark",
    category: "Standard",
    description: "Easy-on-the-eyes slate dark mode",
    swatches: ["#0b1120", "#38bdf8", "#f1f5f9"],
  },
  {
    id: "pokeball",
    name: "Poké Ball",
    category: "Pokémon",
    description: "Classic crisp red, charcoal & bright white",
    swatches: ["#141418", "#ef4444", "#fafafa"],
  },
  {
    id: "pikachu",
    name: "Pikachu (Electric)",
    category: "Pokémon",
    description: "Warm electric gold on deep slate",
    swatches: ["#151822", "#facc15", "#ef4444"],
  },
  {
    id: "charizard",
    name: "Charizard (Fire)",
    category: "Pokémon",
    description: "Volcanic ember orange & crimson dark",
    swatches: ["#160f0d", "#f97316", "#22d3ee"],
  },
  {
    id: "bulbasaur",
    name: "Bulbasaur (Grass)",
    category: "Pokémon",
    description: "Botanical emerald & fresh leaf teal",
    swatches: ["#0b1714", "#10b981", "#a3e635"],
  },
  {
    id: "blastoise",
    name: "Blastoise (Water)",
    category: "Pokémon",
    description: "Deep ocean navy & hydro cyan",
    swatches: ["#091426", "#0ea5e9", "#93c5fd"],
  },
  {
    id: "gengar",
    name: "Gengar (Ghost)",
    category: "Pokémon",
    description: "Shadow violet & midnight indigo",
    swatches: ["#130d21", "#a855f7", "#f43f5e"],
  },
  {
    id: "umbreon",
    name: "Umbreon (Moonlight)",
    category: "Pokémon",
    description: "Midnight obsidian & glowing lunar gold",
    swatches: ["#090c14", "#eab308", "#38bdf8"],
  },
];

export const VALID_THEME_IDS = new Set<ThemeId>(THEME_OPTIONS.map((t) => t.id));

export function isValidTheme(value: unknown): value is ThemeId {
  return typeof value === "string" && VALID_THEME_IDS.has(value as ThemeId);
}
