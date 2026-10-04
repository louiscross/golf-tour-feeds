import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  getTournamentWeekWindow,
  parsePgaScheduleHtml,
  parseTournamentDates,
  selectActiveSlots,
} from "../src/schedule.js";

describe("parseTournamentDates and getTournamentWeekWindow", () => {
  it("parses same-month, cross-month, and New Year rollover ranges", () => {
    const same = parseTournamentDates("May 28 - 31", "2026");
    assert.equal(same.startDate.toISOString(), "2026-05-28T08:00:00.000Z");
    assert.equal(same.endDate.toISOString(), "2026-05-31T23:59:59.000Z");

    const rollover = parseTournamentDates("Dec 29 - Jan 2", "2026");
    assert.equal(rollover.startDate.toISOString(), "2026-12-29T08:00:00.000Z");
    assert.equal(rollover.endDate.toISOString(), "2027-01-02T23:59:59.000Z");

    assert.equal(parseTournamentDates("", "2026"), null);

    const win = getTournamentWeekWindow(same.startDate, same.endDate);
    assert.equal(win.monitoringStart.toISOString(), "2026-05-24T00:00:00.000Z");
  });
});

describe("parsePgaScheduleHtml and selectActiveSlots", () => {
  it("extracts dehydrated __NEXT_DATA__ tournaments and resolves active/upcoming slots", () => {
    const nextPayload = {
      props: {
        pageProps: {
          dehydratedState: {
            queries: [
              {
                queryKey: ["schedule", 2026],
                state: {
                  data: {
                    tournaments: [
                      {
                        tournamentId: "R2026011",
                        name: "THE PLAYERS Championship",
                        displayDate: "Mar 12 - 15",
                        status: "COMPLETED",
                        year: 2026,
                      },
                      {
                        tournamentId: "R2026014",
                        name: "Masters Tournament",
                        displayDate: "Apr 9 - 12",
                        status: "UPCOMING",
                        year: 2026,
                      },
                    ],
                  },
                },
              },
            ],
          },
        },
      },
    };
    const html = `<html><head><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(
      nextPayload
    )}</script></head></html>`;

    const tournaments = parsePgaScheduleHtml(html);
    assert.equal(tournaments.length, 2);
    assert.equal(tournaments[0].tournamentId, "R2026011");

    const duringFirst = selectActiveSlots(tournaments, new Date("2026-03-11T12:00:00.000Z"));
    assert.equal(duringFirst.slotA?.tournamentId, "R2026011");
    assert.equal(duringFirst.slotB?.tournamentId, "R2026014");

    const offSeason = selectActiveSlots(tournaments, new Date("2026-02-01T12:00:00.000Z"));
    assert.equal(offSeason.slotA?.tournamentId, "R2026011");
    assert.equal(offSeason.slotB?.tournamentId, "R2026014");

    const afterSeason = selectActiveSlots(tournaments, new Date("2026-12-20T12:00:00.000Z"));
    assert.equal(afterSeason.slotA?.tournamentId, "R2026014");
    assert.equal(afterSeason.slotB, null);
  });
});
