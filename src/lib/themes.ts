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
  | "umbreon"
  | "mewtwo"
  | "rayquaza"
  | "eevee"
  | "sylveon"
  | "lucario"
  | "jigglypuff"
  | "snorlax"
  | "dragonite"
  | "mimikyu"
  | "ditto";

export interface ThemeOption {
  id: ThemeId;
  name: string;
  category: "Standard" | "Pokémon";
  tone: "light" | "dark" | "auto";
  description: string;
  swatches: [string, string, string];
}

export const THEME_OPTIONS: ThemeOption[] = [
  {
    id: "system",
    name: "System",
    category: "Standard",
    tone: "auto",
    description: "Follows your device Light or Dark mode",
    swatches: ["#f8fafc", "#3b82f6", "#0f172a"],
  },
  {
    id: "light",
    name: "Light",
    category: "Standard",
    tone: "light",
    description: "Clean bright surface for daytime viewing",
    swatches: ["#f8fafc", "#2563eb", "#0f172a"],
  },
  {
    id: "dark",
    name: "Dark",
    category: "Standard",
    tone: "dark",
    description: "Easy-on-the-eyes slate dark mode",
    swatches: ["#0b1120", "#38bdf8", "#f1f5f9"],
  },
  {
    id: "pokeball",
    name: "Poké Ball",
    category: "Pokémon",
    tone: "dark",
    description: "Classic crisp red, charcoal & bright white",
    swatches: ["#141418", "#ef4444", "#fafafa"],
  },
  {
    id: "pikachu",
    name: "Pikachu (Electric)",
    category: "Pokémon",
    tone: "dark",
    description: "Warm electric gold on deep slate",
    swatches: ["#151822", "#facc15", "#ef4444"],
  },
  {
    id: "charizard",
    name: "Charizard (Fire)",
    category: "Pokémon",
    tone: "dark",
    description: "Volcanic ember orange & crimson dark",
    swatches: ["#160f0d", "#f97316", "#22d3ee"],
  },
  {
    id: "bulbasaur",
    name: "Bulbasaur (Grass)",
    category: "Pokémon",
    tone: "dark",
    description: "Botanical emerald & fresh leaf teal",
    swatches: ["#0b1714", "#10b981", "#a3e635"],
  },
  {
    id: "blastoise",
    name: "Blastoise (Water)",
    category: "Pokémon",
    tone: "dark",
    description: "Deep ocean navy & hydro cyan",
    swatches: ["#091426", "#0ea5e9", "#93c5fd"],
  },
  {
    id: "gengar",
    name: "Gengar (Ghost)",
    category: "Pokémon",
    tone: "dark",
    description: "Shadow violet & midnight indigo",
    swatches: ["#130d21", "#a855f7", "#f43f5e"],
  },
  {
    id: "umbreon",
    name: "Umbreon (Moonlight)",
    category: "Pokémon",
    tone: "dark",
    description: "Midnight obsidian & glowing lunar gold",
    swatches: ["#090c14", "#eab308", "#38bdf8"],
  },
  {
    id: "mewtwo",
    name: "Mewtwo (Psychic Lab)",
    category: "Pokémon",
    tone: "dark",
    description: "Cosmic lab slate & luminous psychic magenta",
    swatches: ["#130d1d", "#e879f9", "#a855f7"],
  },
  {
    id: "rayquaza",
    name: "Rayquaza (Sky Emerald)",
    category: "Pokémon",
    tone: "dark",
    description: "Obsidian dragon-scale & radiant emerald gold",
    swatches: ["#07120e", "#22c55e", "#facc15"],
  },
  {
    id: "eevee",
    name: "Eevee (Warm Caramel)",
    category: "Pokémon",
    tone: "dark",
    description: "Cosy espresso brown, warm amber & cream",
    swatches: ["#17110d", "#f59e0b", "#fef3c7"],
  },
  {
    id: "sylveon",
    name: "Sylveon (Fairy Ribbon)",
    category: "Pokémon",
    tone: "light",
    description: "Bright pastel rose, fairy pink & sky blue",
    swatches: ["#fff5f9", "#ec4899", "#38bdf8"],
  },
  {
    id: "lucario",
    name: "Lucario (Aura Steel)",
    category: "Pokémon",
    tone: "dark",
    description: "Deep aura cobalt, steel slate & golden crest",
    swatches: ["#09101f", "#3b82f6", "#facc15"],
  },
  {
    id: "jigglypuff",
    name: "Jigglypuff (Pastel Pop)",
    category: "Pokémon",
    tone: "light",
    description: "Crisp cotton-candy light surface & berry rose",
    swatches: ["#fff7fa", "#f43f5e", "#2dd4bf"],
  },
  {
    id: "snorlax",
    name: "Snorlax (Forest Nap)",
    category: "Pokémon",
    tone: "dark",
    description: "Calm deep pine teal, sage mint & warm cream",
    swatches: ["#0a1718", "#2dd4bf", "#fde68a"],
  },
  {
    id: "dragonite",
    name: "Dragonite (Sunset Gold)",
    category: "Pokémon",
    tone: "dark",
    description: "Warm sunset dusk navy, tangerine & seafoam",
    swatches: ["#141320", "#fb923c", "#14b8a6"],
  },
  {
    id: "mimikyu",
    name: "Mimikyu (Spooky Cloth)",
    category: "Pokémon",
    tone: "dark",
    description: "Haunted charcoal sepia, rag gold & crayon red",
    swatches: ["#15130f", "#eab308", "#ef4444"],
  },
  {
    id: "ditto",
    name: "Ditto (Transform Lilac)",
    category: "Pokémon",
    tone: "dark",
    description: "Playful velvet plum & soft transform lilac",
    swatches: ["#180f21", "#d946ef", "#f472b6"],
  },
];

export const VALID_THEME_IDS = new Set<ThemeId>(THEME_OPTIONS.map((t) => t.id));

export function isValidTheme(value: unknown): value is ThemeId {
  return typeof value === "string" && VALID_THEME_IDS.has(value as ThemeId);
}
