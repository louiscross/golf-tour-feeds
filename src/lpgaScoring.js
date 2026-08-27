import { logger } from "./logger.js";
import { convertDisplayName } from "./names.js";

let cachedActiveSlug = null;
let cachedSlugTimestamp = 0;
const SLUG_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes cache

/**
 * Dynamically resolves the active LPGA tournament slug from lpga.com homepage
 */
export async function getActiveLpgaTournamentSlug() {
  const now = Date.now();
  if (cachedActiveSlug && now - cachedSlugTimestamp < SLUG_CACHE_TTL_MS) {
    return cachedActiveSlug;
  }

  if (process.env.LPGA_TOURNAMENT_SLUG) {
    cachedActiveSlug = process.env.LPGA_TOURNAMENT_SLUG;
    cachedSlugTimestamp = now;
    return cachedActiveSlug;
  }

  try {
    const res = await fetch("https://www.lpga.com/", {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
      }
    });

    if (res.ok) {
      const html = await res.text();
      const match = html.match(/\/tournaments\/([a-zA-Z0-9\-]+)\/leaderboard/);
      if (match && match[1]) {
        cachedActiveSlug = match[1];
        cachedSlugTimestamp = now;
        logger.info(`[LPGA] Auto-discovered active tournament slug: "${cachedActiveSlug}"`);
        return cachedActiveSlug;
      }
    }
  } catch (err) {
    logger.warn(`[LPGA] Failed to auto-discover active slug from homepage: ${err.message}`);
  }

  // Fallback to cached or default
  return cachedActiveSlug || "fm-championship";
}

/**
 * Fetches and parses the live LPGA leaderboard from lpga.com Next.js SSR feed
 * @param {string} [tournamentSlug] - Optional tournament slug (e.g. "fm-championship"), defaults to auto-discovered active tournament
 */
export async function fetchLpgaCurrentLeaderboard(tournamentSlug = null) {
  const slug = tournamentSlug || await getActiveLpgaTournamentSlug();
  const url = `https://www.lpga.com/tournaments/${slug}/leaderboard`;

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
    let tournamentInfo = { name: "LPGA Tournament", tournamentId: null, tournamentCode: null, slug };
    const contextMatch = unescaped.match(/"contextItem":\{"tourId":\d+,"tournamentId":(\d+),"tournamentCode":"([^"]+)","year":\d+,"name":"([^"]+)"/);
    if (contextMatch) {
      tournamentInfo = {
        tournamentId: contextMatch[1],
        tournamentCode: contextMatch[2],
        name: contextMatch[3],
        slug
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

      const pos = (m[2] || "-").trim();
      const thru = (m[5] || "-").trim();
      const roundToPar = (m[3] || "E").trim();
      const posUpper = pos.toUpperCase();
      const isWd = posUpper === "WD" || posUpper === "W/D" || posUpper === "DQ" || thru.toUpperCase() === "WD";

      entries.push({
        playerId: entryId,
        displayName: player.displayName,
        firstName: player.firstName,
        lastName: player.lastName,
        country: player.country,
        position: pos,
        roundToPar,
        toPar: m[4] || "E",
        thru,
        strokes: m[6] || "0",
        isWd,
        status: isWd ? "WD" : "ACTIVE"
      });
    }

    return {
      tournament: tournamentInfo,
      totalPlayers: entries.length,
      entries
    };
  } catch (error) {
    logger.error(`Failed to fetch LPGA live leaderboard for slug "${slug}"`, error);
    throw error;
  }
}

function normalizeName(name) {
  if (!name) return "";
  return name.trim().toLowerCase().replace(/[^a-z0-9 ]/g, "");
}

/**
 * Fetches and formats the live LPGA field for field-status and status monitoring
 */
export async function fetchLpgaTourField(tournamentSlug = null) {
  try {
    const data = await fetchLpgaCurrentLeaderboard(tournamentSlug);
    const eventId = data.tournament.tournamentId || "active";
    const fieldId = `lpga_${eventId}`;
    const eventName = data.tournament.name || "LPGA Tour Event";

    const parsedPlayers = new Map();
    for (const entry of data.entries) {
      const pId = String(entry.playerId);
      const normName = normalizeName(entry.displayName);

      parsedPlayers.set(pId, {
        id: pId,
        displayName: entry.displayName,
        normalizedName: normName,
        firstName: entry.firstName,
        lastName: entry.lastName,
        country: entry.country,
        position: entry.position,
        thru: entry.thru,
        status: entry.isWd ? "WD" : "ACTIVE",
        isWd: entry.isWd,
        rawStatus: { position: entry.position, thru: entry.thru }
      });
    }

    return {
      eventId,
      fieldId,
      eventName,
      players: parsedPlayers,
      totalCompetitors: parsedPlayers.size,
      statusState: parsedPlayers.size > 0 ? "active" : "pre"
    };
  } catch (err) {
    logger.error("Failed to fetch LPGA tour field from official source", err);
    return null;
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
