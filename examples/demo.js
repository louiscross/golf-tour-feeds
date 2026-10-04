import {
  areSameTournament,
  convertDisplayName,
  createAdvisoryLocker,
  findBestMatchingTournament,
  formatLeaderboardTable,
  parsePgaScheduleHtml,
  selectActiveSlots,
  validatePgaGraphQLResponse,
} from "../src/index.js";

const locker = createAdvisoryLocker();
const result = await locker.withLock("sync:R2026014:28089", async () => {
  return validatePgaGraphQLResponse({
    data: {
      field: {
        players: [{ id: "28089", displayName: "Scheffler, Scottie" }],
        alternates: [],
      },
    },
  });
});
console.log("Locked GraphQL schema validation:", result);

const scheduleHtml = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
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
})}</script>`;

const tournaments = parsePgaScheduleHtml(scheduleHtml);
const active = selectActiveSlots(tournaments, new Date("2026-04-10T12:00:00.000Z"));
console.log("Active slot:", active.slotA?.tournamentId, active.slotA?.name);

console.log(
  "Canonical Open match:",
  areSameTournament("The Open Championship", "British Open"),
  findBestMatchingTournament("Sawgrass #theplayers", [{ name: "THE PLAYERS Championship" }])
);

const leaderboardText = formatLeaderboardTable({
  tournament: { name: "Demo Championship" },
  totalPlayers: 1,
  entries: [
    {
      position: "1",
      displayName: convertDisplayName("Fleetwood, Tommy") === "Tommy Fleetwood" ? "Fleetwood, Tommy" : "",
      toPar: "-6",
      roundToPar: "-3",
      thru: "F",
    },
  ],
});
console.log(leaderboardText);
