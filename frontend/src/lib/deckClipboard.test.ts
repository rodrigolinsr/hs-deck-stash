import { describe, expect, it } from "vitest";
import { formatDeckClipboard, parseDeckClipboard } from "./deckClipboard";

describe("formatDeckClipboard", () => {
  it("creates an HSReplay-style export that the paste parser can read", () => {
    const text = formatDeckClipboard({
      name: "Dragon Warrior",
      heroClassName: "Warrior",
      format: "Standard",
      cards: [
        { count: 1, cost: 4, name: "Warptooth" },
        { count: 2, cost: 1, name: "Cannonmaster" },
      ],
      code: "AAECAQcC69YHstgHDuPmBqr8Bqv8BqWFB+iHB9KXB7etB+yyB7XAB5XCB5vCB5zCB6ngB/vgBwAA",
    });

    expect(text).toContain("### Dragon Warrior\n# Class: Warrior\n# Format: Standard\n#");
    expect(text).toContain("# 2x (1) Cannonmaster\n# 1x (4) Warptooth");
    expect(parseDeckClipboard(text)).toMatchObject({
      name: "Dragon Warrior",
      className: "Warrior",
      format: "Standard",
      isAnnotated: true,
    });
  });
});
