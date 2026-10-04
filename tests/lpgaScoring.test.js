import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  formatLeaderboardTable,
  parseActiveSlugFromHtml,
  parseLpgaLeaderboardHtml,
} from "../src/lpgaScoring.js";

describe("LPGA HTML parsers and table formatter", () => {
  it("extracts active tournament slug from homepage HTML", () => {
    const html = '<a href="/tournaments/chevron-championship/leaderboard">Leaderboard</a>';
    assert.equal(parseActiveSlugFromHtml(html), "chevron-championship");
    assert.equal(parseActiveSlugFromHtml("<html></html>"), null);
  });

  it("parses escaped RSC leaderboard chunks and formats plain text without HTML or emojis", () => {
    const chunkPayload = JSON.stringify({
      contextItem: {
        tourId: 1,
        tournamentId: 4050,
        tournamentCode: "LPGA4050",
        year: 2026,
        name: "Women's Open",
      },
      players: [
        {
          playerId: 101,
          firstName: "Nelly",
          lastName: "Korda",
          shortName: "N. Korda",
          countryAbbr: "USA",
        },
        {
          playerId: 102,
          firstName: "Charley",
          lastName: "Hull",
          shortName: "C. Hull",
          countryAbbr: "ENG",
        },
      ],
      rows: [
        { entryId: 101, position: "1", roundToPar: "-4", toPar: "-10", thru: "F", strokes: "68" },
        { entryId: 102, position: "WD", roundToPar: "E", toPar: "+1", thru: "9", strokes: "38" },
      ],
    });
    const escapedChunk = JSON.stringify(chunkPayload);
    const html = `<script>self.__next_f.push([1,${escapedChunk}])</script>`;

    const parsed = parseLpgaLeaderboardHtml(html, "womens-open");
    assert.equal(parsed.tournament.name, "Women's Open");
    assert.equal(parsed.totalPlayers, 2);
    assert.equal(parsed.entries[0].displayName, "Korda, Nelly");
    assert.equal(parsed.entries[0].status, "ACTIVE");
    assert.equal(parsed.entries[1].status, "WD");

    const table = formatLeaderboardTable(parsed, 10);
    assert.match(table, /LPGA Tour: Women's Open/);
    assert.match(table, /Nelly Korda/);
    assert.doesNotMatch(table, /<b>|<code>/);
    assert.equal([...table].some((ch) => ch.codePointAt(0) > 0x2600), false);
  });
});
