import { logger } from "./logger.js";
import { convertDisplayName } from "./names.js";

/**
 * Fetches and parses the live LPGA leaderboard from lpga.com Next.js SSR feed
 * @param {string} [tournamentSlug] - Optional tournament slug (e.g. "fm-championship"), defaults to active "/leaderboard"
 */
export async function fetchLpgaCurrentLeaderboard(tournamentSlug = null) {
  const url = tournamentSlug 
    ? `https://www.lpga.com/tournaments/${tournamentSlug}/leaderboard`
    : `https://www.lpga.com/leaderboard`;

  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
      }
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${await res.text()}`);
    }

    const html = await res.text();
    const nextFRegex = /self\.__next_f\.push\(\[1,"(.*)"\]\)/g;
    let m;
    let fullPayload = "";
    while ((m = nextFRegex.exec(html)) !== null) {
      fullPayload += m[1];
    }

    const unescaped = fullPayload
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, '\\')
      .replace(/\\n/g, '\n')
      .replace(/\\r/g, '\r')
      .replace(/\\t/g, '\t');

    // Extract tournament metadata from contextItem
    let tournamentInfo = { name: "LPGA Tournament", tournamentId: null, tournamentCode: null };
    const contextMatch = unescaped.match(/"contextItem":\{"tourId":\d+,"tournamentId":(\d+),"tournamentCode":"([^"]+)","year":\d+,"name":"([^"]+)"/);
    if (contextMatch) {
      tournamentInfo = {
        tournamentId: contextMatch[1],
        tournamentCode: contextMatch[2],
        name: contextMatch[3]
      };
    }

    // Parse Player Entries
    const playerRegex = /"playerId":(\d+),"firstName":"([^"]*)","lastName":"([^"]*)","shortName":"([^"]*)","countryAbbr":"([^"]*)"/g;
    const playersMap = new Map();
    while ((m = playerRegex.exec(unescaped)) !== null) {
      playersMap.set(m[1], {
        playerId: m[1],
        firstName: m[2],
        lastName: m[3],
        displayName: `${m[3]}, ${m[2]}`.trim(),
        shortName: m[4],
        country: m[5]
      });
    }

    // Parse Leaderboard row data
    const entries = [];
    const entryRegex = /"entryId":(\d+)[^}]*?"position":"([^"]*)"[^}]*?"roundToPar":"([^"]*)"[^}]*?"toPar":"([^"]*)"[^}]*?"thru":"([^"]*)"[^}]*?"strokes":"([^"]*)"/g;
    
    while ((m = entryRegex.exec(unescaped)) !== null) {
      const entryId = m[1];
      const player = playersMap.get(entryId) || {
        playerId: entryId,
        displayName: `Player #${entryId}`,
        firstName: "",
        lastName: ""
      };

      entries.push({
        playerId: entryId,
        displayName: player.displayName,
        firstName: player.firstName,
        lastName: player.lastName,
        country: player.country,
        position: m[2] || "-",
        roundToPar: m[3] || "E",
        toPar: m[4] || "E",
        thru: m[5] || "-",
        strokes: m[6] || "0"
      });
    }

    return {
      tournament: tournamentInfo,
      totalPlayers: entries.length,
      entries
    };
  } catch (error) {
    logger.error("Failed to fetch LPGA live leaderboard", error);
    throw error;
  }
}

/**
 * Generates formatted HTML summary for status Admin bot or status
 */
export async function getLpgaLeaderboardSummary(limit = 10) {
  const data = await fetchLpgaCurrentLeaderboard();
  const topPlayers = data.entries.slice(0, limit);

  const lines = [
    `🌸 <b>LPGA Tour Live Leaderboard</b>`,
    `🏆 <b>Tournament:</b> ${data.tournament.name}`,
    `👥 <b>Field:</b> ${data.totalPlayers} players`,
    `----------------------------------`
  ];

  if (topPlayers.length === 0) {
    lines.push(`ℹ️ <i>Leaderboard is currently pending first round tee times.</i>`);
  } else {
    for (const p of topPlayers) {
      const pos = p.position ? (p.position.startsWith("T") || p.position === "-" ? p.position : `#${p.position}`) : "-";
      const cleanName = convertDisplayName(p.displayName);
      const thruStr = p.thru ? `(Thru: ${p.thru})` : "";
      lines.push(`<b>${pos}</b> <b>${cleanName}</b> | Total: <code>${p.toPar}</code> | Today: <code>${p.roundToPar}</code> ${thruStr}`);
    }
  }

  return lines.join("\n");
}
