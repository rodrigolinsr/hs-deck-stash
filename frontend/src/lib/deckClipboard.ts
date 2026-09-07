export interface ParsedDeckClipboard {
  code: string;
  name?: string;
  className?: string;
  format?: string;
  isAnnotated: boolean;
}

export interface DeckClipboardExport {
  name: string;
  code: string;
  heroClassName: string;
  format: string;
  cards: Array<{ count: number; cost: number; name: string }>;
}

/**
 * Creates the annotated deck-list text understood by Hearthstone and by this
 * app's paste flow. Cards are sorted the same way deck lists are conventionally
 * displayed, without changing the underlying deck code.
 */
export function formatDeckClipboard({ name, code, heroClassName, format, cards }: DeckClipboardExport): string {
  const cardLines = [...cards]
    .sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name))
    .map((card) => `# ${card.count}x (${card.cost}) ${card.name}`);

  return [
    `### ${name.replace(/[\r\n]+/g, " ").trim()}`,
    `# Class: ${heroClassName}`,
    `# Format: ${format}`,
    "#",
    ...cardLines,
    "#",
    code.trim(),
    "# To use this deck, copy it to your clipboard and create a new deck in Hearthstone",
  ].join("\n");
}

/**
 * Hearthstone and HSReplay copy a human-readable deck list around one
 * base64 deck-string line. Keep parsing deliberately conservative: the
 * backend remains the authority that validates and decodes the code.
 */
export function parseDeckClipboard(text: string): ParsedDeckClipboard | null {
  const codeMatch = text.match(/^\s*([A-Za-z0-9+/]{20,}={0,2})\s*$/m);
  if (!codeMatch) return null;

  const value = (pattern: RegExp) => text.match(pattern)?.[1]?.trim() || undefined;
  const name = value(/^###\s+(.+?)\s*$/m);
  const className = value(/^#\s*Class\s*:\s*(.+?)\s*$/mi);
  const format = value(/^#\s*Format\s*:\s*(.+?)\s*$/mi);

  return {
    code: codeMatch[1],
    name,
    className,
    format,
    isAnnotated: Boolean(name || className || format),
  };
}
