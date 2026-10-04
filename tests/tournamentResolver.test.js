import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { convertDisplayName } from "../src/names.js";
import {
  areSameTournament,
  findBestMatchingTournament,
  getTournamentMatchScore,
  matchesTournament,
} from "../src/tournamentResolver.js";

describe("convertDisplayName", () => {
  it("normalizes Last, First strings safely", () => {
    assert.equal(convertDisplayName("McIlroy, Rory"), "Rory McIlroy");
    assert.equal(convertDisplayName("Tiger Woods"), "Tiger Woods");
    assert.equal(convertDisplayName(""), "");
  });
});

describe("tournamentResolver", () => {
  it("matches case-insensitive canonical aliases across both arguments", () => {
    assert.equal(
      getTournamentMatchScore("Field notes from British Open practice", "The Open Championship"),
      90
    );
    assert.equal(
      getTournamentMatchScore("Field update from #wmphoenixopen today", "WM Phoenix Open"),
      90
    );
    assert.equal(areSameTournament("The Open Championship", "British Open"), true);
    assert.equal(
      areSameTournament("the Memorial Tournament presented by Workday", "The Memorial Tournament"),
      true
    );
    assert.equal(areSameTournament("John Deere Classic", "Arnold Palmer Invitational"), false);
  });

  it("picks a unique leader above threshold and rejects ambiguous ties", () => {
    const best = findBestMatchingTournament("Sawgrass updates for #theplayers", [
      { id: "1", name: "THE PLAYERS Championship" },
      { id: "2", name: "Valspar Championship" },
    ]);
    assert.equal(best?.tournament.id, "1");
    assert.equal(best?.score, 90);
    assert.equal(
      matchesTournament(
        "Practice round ahead of Arnold Palmer week",
        "Arnold Palmer Invitational presented by Mastercard"
      ),
      true
    );

    const tie = findBestMatchingTournament("Memorial notes", [
      { id: "a", name: "The Memorial Tournament" },
      { id: "b", name: "the Memorial Tournament presented by Workday" },
    ]);
    assert.equal(tie, null);
  });
});
