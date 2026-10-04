import { logger } from "./logger.js";
import { convertDisplayName } from "./names.js";

const SLUG_CACHE_TTL_MS = 10 * 60 * 1000;
const DEFAULT_TIMEOUT_MS = 10_000;

let cachedActiveSlug = null;
let cachedSlugTimestamp = 0;

export function clearLpgaSlugCache() {
  cachedActiveSlug = null;
  cachedSlugTimestamp = 0;
}

/**
 * Extracts the active LPGA leaderboard slug from lpga.com HTML.
 */
export function parseActiveSlugFromHtml(html) {
  if (typeof html !== "string") return null;
  const match = html.match(/\/tournaments\/([a-zA-Z0-9-]+)\/leaderboard/);
  return match && match[1] ? match[1] : null;
}

/**
 * Discovers the currently featured LPGA tournament slug from lpga.com.
 */
export async function getActiveLpgaTournamentSlug({
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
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
    const res = await fetchImpl("https://www.lpga.com/", {
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; golf-tour-feeds/0.1)",
        Accept: "text/html,application/xhtml+xml",
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.ok) {
      const slug = parseActiveSlugFromHtml(await res.text());
      if (slug) {
        cachedActiveSlug = slug;
        cachedSlugTimestamp = now;
        return cachedActiveSlug;
      }
    }
  } catch (err) {
    logger.warn(`Failed to discover active LPGA slug: ${err.message}`);
  }
  return cachedActiveSlug;
}

/**
 * Parses LPGA Next.js RSC stream chunks from leaderboard HTML into normalized entries.
 */
export function parseLpgaLeaderboardHtml(html, slug = "") {
  if (typeof html !== "string" || !html) {
    throw new Error("LPGA leaderboard HTML must be a non-empty string.");
  }

  const nextFRegex = /self\.__next_f\.push\(\[1,"([\s\S]*?)"\]\)/g;
  let fullPayload = "";
  let m;
  while ((m = nextFRegex.exec(html)) !== null) {
    fullPayload += m[1];
  }

  const unescaped = fullPayload
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, "\\")
    .replace(/\\n/g, "\n")
    .replace(/\\r/g, "\r")
    .replace(/\\t/g, "\t");

  let tournamentInfo = {
    name: "LPGA Tournament",
    tournamentId: null,
    tournamentCode: null,
    slug,
  };
  const contextMatch = unescaped.match(
    /"contextItem":\{"tourId":\d+,"tournamentId":(\d+),"tournamentCode":"([^"]+)","year":\d+,"name":"([^"]+)"/
  );
  if (contextMatch) {
    tournamentInfo = {
      tournamentId: contextMatch[1],
      tournamentCode: contextMatch[2],
      name: contextMatch[3],
      slug,
    };
  }

  const playerRegex =
    /"playerId":(\d+),"firstName":"([^"]*)","lastName":"([^"]*)","shortName":"([^"]*)","countryAbbr":"([^"]*)"/g;
  const playersMap = new Map();
  while ((m = playerRegex.exec(unescaped)) !== null) {
    playersMap.set(m[1], {
      playerId: m[1],
      firstName: m[2],
      lastName: m[3],
      displayName: `${m[3]}, ${m[2]}`.trim(),
      shortName: m[4],
      country: m[5],
    });
  }

  const entries = [];
  const entryRegex =
    /"entryId":(\d+)[^}]*?"position":"([^"]*)"[^}]*?"roundToPar":"([^"]*)"[^}]*?"toPar":"([^"]*)"[^}]*?"thru":"([^"]*)"[^}]*?"strokes":"([^"]*)"/g;
  while ((m = entryRegex.exec(unescaped)) !== null) {
    const entryId = m[1];
    const player = playersMap.get(entryId) || {
      playerId: entryId,
      displayName: `Player #${entryId}`,
      firstName: "",
      lastName: "",
      country: "",
    };

    const position = (m[2] || "-").trim();
    const thru = (m[5] || "-").trim();
    const roundToPar = (m[3] || "E").trim();
    const posUpper = position.toUpperCase();
    const isWithdrawn =
      posUpper === "WD" || posUpper === "W/D" || posUpper === "DQ" || thru.toUpperCase() === "WD";

    entries.push(
      Object.freeze({
        playerId: entryId,
        displayName: player.displayName,
        firstName: player.firstName,
        lastName: player.lastName,
        country: player.country,
        position,
        roundToPar,
        toPar: m[4] || "E",
        thru,
        strokes: m[6] || "0",
        status: isWithdrawn ? "WD" : "ACTIVE",
      })
    );
  }

  return Object.freeze({
    tournament: Object.freeze(tournamentInfo),
    totalPlayers: entries.length,
    entries: Object.freeze(entries),
  });
}

/**
 * Fetches and parses the live LPGA leaderboard from lpga.com.
 */
export async function fetchLpgaCurrentLeaderboard(
  tournamentSlug = null,
  { fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}
) {
  const slug = tournamentSlug || (await getActiveLpgaTournamentSlug({ fetchImpl, timeoutMs }));
  if (!slug) {
    throw new Error("Could not resolve an active LPGA tournament slug.");
  }
  const url = `https://www.lpga.com/tournaments/${slug}/leaderboard`;
  const res = await fetchImpl(url, {
    headers: {
      "User-Agent": "Mozilla/5.0 (compatible; golf-tour-feeds/0.1)",
      Accept: "text/html,application/xhtml+xml",
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching LPGA leaderboard`);
  }
  return parseLpgaLeaderboardHtml(await res.text(), slug);
}

/**
 * Fetches and normalizes the LPGA field into an ID-indexed Map.
 */
export async function fetchLpgaTourField(tournamentSlug = null, options = {}) {
  try {
    const data = await fetchLpgaCurrentLeaderboard(tournamentSlug, options);
    const eventId = data.tournament.tournamentId || "active";
    const parsedPlayers = new Map();
    for (const entry of data.entries) {
      parsedPlayers.set(entry.playerId, {
        id: entry.playerId,
        displayName: entry.displayName,
        normalizedName: entry.displayName.toLowerCase().replace(/[^a-z0-9 ]/g, "").trim(),
        firstName: entry.firstName,
        lastName: entry.lastName,
        country: entry.country,
        position: entry.position,
        thru: entry.thru,
        status: entry.status,
      });
    }
    return Object.freeze({
      eventId,
      fieldId: `lpga_${eventId}`,
      eventName: data.tournament.name || "LPGA Tour Event",
      players: parsedPlayers,
      totalCompetitors: parsedPlayers.size,
      statusState: parsedPlayers.size > 0 ? "active" : "pre",
    });
  } catch (err) {
    logger.error("Failed to fetch LPGA tour field", err);
    return null;
  }
}

/**
 * Formats a parsed LPGA leaderboard as plain, aligned terminal text.
 */
export function formatLeaderboardTable(data, limit = 10) {
  const topPlayers = (data?.entries || []).slice(0, limit);
  const header = [
    `LPGA Tour: ${data?.tournament?.name || "Unknown"}`,
    `Field size: ${data?.totalPlayers ?? topPlayers.length} players`,
  ];

  if (topPlayers.length === 0) {
    return `${header.join("\n")}\nLeaderboard pending first-round tee times.`;
  }

  const rows = topPlayers.map((p) => {
    const pos = p.position || "-";
    const cleanName = convertDisplayName(p.displayName);
    const thru = p.thru ? ` (Thru ${p.thru})` : "";
    return `${pos.padEnd(4)} ${cleanName.padEnd(24)} Total: ${String(p.toPar).padEnd(4)} Round: ${String(p.roundToPar)}${thru}`;
  });

  return `${header.join("\n")}\n${rows.join("\n")}`;
}
