export interface PtcglDeckCard {
  name: string;
  supertype: string;
  ptcgoCode?: string | null;
  setId: string;
  localId: string;
  quantity: number;
}

/**
 * Exports a deck into standard Pokemon TCG Live (PTCGL) importable text format.
 */
export function exportDeckToPtcgl(cards: PtcglDeckCard[]): string {
  const pokemon = cards.filter((c) => c.supertype.toLowerCase() === "pokemon");
  const trainer = cards.filter((c) => c.supertype.toLowerCase() === "trainer");
  const energy = cards.filter((c) => c.supertype.toLowerCase() === "energy");

  const sum = (list: PtcglDeckCard[]) => list.reduce((a, b) => a + b.quantity, 0);
  const formatLine = (c: PtcglDeckCard) =>
    `${c.quantity} ${c.name} ${(c.ptcgoCode || c.setId).toUpperCase()} ${c.localId}`;

  const sections: string[] = [];
  if (pokemon.length > 0) {
    sections.push(`Pokémon: ${sum(pokemon)}\n${pokemon.map(formatLine).join("\n")}`);
  }
  if (trainer.length > 0) {
    sections.push(`Trainer: ${sum(trainer)}\n${trainer.map(formatLine).join("\n")}`);
  }
  if (energy.length > 0) {
    sections.push(`Energy: ${sum(energy)}\n${energy.map(formatLine).join("\n")}`);
  }

  sections.push(`Total Cards: ${sum(cards)}`);
  return sections.join("\n\n");
}
