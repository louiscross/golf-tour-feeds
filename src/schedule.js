import { logger } from "./logger.js";

export const PGA_SCHEDULE_URL = "https://www.pgatour.com/schedule";
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const DEFAULT_TIMEOUT_MS = 10_000;

let scheduleCache = null;
let lastFetchedAt = 0;

const MONTHS = Object.freeze({
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
});

export function clearScheduleCache() {
  scheduleCache = null;
  lastFetchedAt = 0;
}

/**
 * Parses display dates like "May 28 - 31" or "Dec 29 - Jan 2" using an integer year.
 */
export function parseTournamentDates(displayDate, yearStr) {
  if (!displayDate || !yearStr) return null;
  const year = Number.parseInt(String(yearStr), 10);
  if (!Number.isFinite(year)) return null;

  const crossMatch = String(displayDate)
    .trim()
    .match(/^([A-Za-z]+)\s+(\d+)\s*-\s*([A-Za-z]+)\s+(\d+)$/);
  if (crossMatch) {
    const m1 = MONTHS[crossMatch[1].toLowerCase().slice(0, 3)];
    const d1 = Number.parseInt(crossMatch[2], 10);
    const m2 = MONTHS[crossMatch[3].toLowerCase().slice(0, 3)];
    const d2 = Number.parseInt(crossMatch[4], 10);
    if (m1 !== undefined && m2 !== undefined) {
      const startDate = new Date(Date.UTC(year, m1, d1, 8, 0, 0));
      const endYear = m2 < m1 ? year + 1 : year;
      const endDate = new Date(Date.UTC(endYear, m2, d2, 23, 59, 59));
      return Object.freeze({ startDate, endDate });
    }
  }

  const sameMatch = String(displayDate)
    .trim()
    .match(/^([A-Za-z]+)\s+(\d+)\s*-\s*(\d+)$/);
  if (sameMatch) {
    const m = MONTHS[sameMatch[1].toLowerCase().slice(0, 3)];
    const d1 = Number.parseInt(sameMatch[2], 10);
    const d2 = Number.parseInt(sameMatch[3], 10);
    if (m !== undefined) {
      const startDate = new Date(Date.UTC(year, m, d1, 8, 0, 0));
      const endDate = new Date(Date.UTC(year, m, d2, 23, 59, 59));
      return Object.freeze({ startDate, endDate });
    }
  }

  return null;
}

/**
 * Computes Sunday 00:00 UTC to Sunday 23:59:59 UTC monitoring bounds around a tournament.
 */
export function getTournamentWeekWindow(startDate, endDate) {
  if (!(startDate instanceof Date) || !(endDate instanceof Date)) return null;
  const monitoringStart = new Date(startDate.getTime() - 4 * 24 * 60 * 60 * 1000);
  monitoringStart.setUTCHours(0, 0, 0, 0);
  const monitoringEnd = new Date(endDate.getTime());
  monitoringEnd.setUTCHours(23, 59, 59, 999);
  return Object.freeze({ monitoringStart, monitoringEnd });
}

/**
 * Pure parser extracting tournament schedule records from pgatour.com __NEXT_DATA__ HTML.
 */
export function parsePgaScheduleHtml(html) {
  if (typeof html !== "string" || !html) {
    throw new Error("Schedule HTML must be a non-empty string.");
  }
  const nextDataMatch = html.match(
    /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/
  );
  if (!nextDataMatch) {
    throw new Error("Could not find __NEXT_DATA__ script tag in schedule HTML.");
  }

  const parsed = JSON.parse(nextDataMatch[1].trim());
  const queries = parsed?.props?.pageProps?.dehydratedState?.queries || [];
  const scheduleQuery = queries.find(
    (q) => Array.isArray(q?.queryKey) && q.queryKey[0] === "schedule"
  );
  const tournaments = scheduleQuery?.state?.data?.tournaments || [];
  if (!Array.isArray(tournaments) || tournaments.length === 0) {
    throw new Error("PGA preloaded schedule contained no tournaments.");
  }

  return Object.freeze(
    tournaments
      .map((t) => {
        const parsedDates = parseTournamentDates(t.displayDate, t.year);
        const window = parsedDates
          ? getTournamentWeekWindow(parsedDates.startDate, parsedDates.endDate)
          : null;
        return Object.freeze({
          tournamentId: String(t.tournamentId || ""),
          name: String(t.name || ""),
          displayDate: String(t.displayDate || ""),
          status: t.status || null,
          year: t.year || null,
          startDate: parsedDates?.startDate || null,
          endDate: parsedDates?.endDate || null,
          monitoringStart: window?.monitoringStart || null,
          monitoringEnd: window?.monitoringEnd || null,
        });
      })
      .filter((t) => t.tournamentId && t.startDate)
  );
}

/**
 * Selects primary (slotA) and secondary/next (slotB) tournaments for a given timestamp.
 */
export function selectActiveSlots(tournaments, now = new Date()) {
  if (!Array.isArray(tournaments) || tournaments.length === 0) {
    return Object.freeze({ slotA: null, slotB: null });
  }

  const active = tournaments.filter(
    (t) => t.monitoringStart && t.monitoringEnd && now >= t.monitoringStart && now <= t.monitoringEnd
  );

  let slotA = null;
  let slotB = null;

  if (active.length >= 2) {
    slotA = active[0];
    slotB = active[1];
  } else if (active.length === 1) {
    slotA = active[0];
    const upcoming = tournaments.filter(
      (t) => t.monitoringStart && t.monitoringStart > now && t.tournamentId !== slotA.tournamentId
    );
    if (upcoming.length > 0) {
      slotB = upcoming[0];
    } else {
      const idx = tournaments.indexOf(slotA);
      if (idx !== -1 && idx + 1 < tournaments.length) {
        slotB = tournaments[idx + 1];
      }
    }
  } else {
    const upcoming = tournaments.filter((t) => t.monitoringStart && now < t.monitoringStart);
    if (upcoming.length > 0) {
      slotA = upcoming[0];
      slotB = upcoming[1] || null;
    } else {
      slotA = tournaments[tournaments.length - 1];
    }
  }

  return Object.freeze({ slotA: slotA || null, slotB: slotB || null });
}

/**
 * Fetches and caches the current PGA Tour schedule from pgatour.com.
 */
export async function fetchPgaSchedule({
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  forceRefresh = false,
} = {}) {
  const now = Date.now();
  if (!forceRefresh && scheduleCache && now - lastFetchedAt < CACHE_TTL_MS) {
    return scheduleCache;
  }

  try {
    const response = await fetchImpl(PGA_SCHEDULE_URL, {
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; golf-tour-feeds/0.1)",
        Accept: "text/html,application/xhtml+xml",
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const html = await response.text();
    scheduleCache = parsePgaScheduleHtml(html);
    lastFetchedAt = now;
    return scheduleCache;
  } catch (error) {
    logger.error("Failed to fetch PGA Tour schedule", error);
    if (scheduleCache) {
      return scheduleCache;
    }
    throw error;
  }
}

/**
 * Resolves the active tournament slots from schedule overrides or live PGA Tour schedule.
 */
export async function getActiveSlots({
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  now = new Date(),
} = {}) {
  if (process.env.PGA_FIELD_ID_OVERRIDE_A || process.env.PGA_FIELD_ID_OVERRIDE_B) {
    return Object.freeze({
      slotA: process.env.PGA_FIELD_ID_OVERRIDE_A
        ? Object.freeze({
            tournamentId: process.env.PGA_FIELD_ID_OVERRIDE_A,
            name: process.env.PGA_TOURNAMENT_NAME_OVERRIDE_A || "Override Slot A",
          })
        : null,
      slotB: process.env.PGA_FIELD_ID_OVERRIDE_B
        ? Object.freeze({
            tournamentId: process.env.PGA_FIELD_ID_OVERRIDE_B,
            name: process.env.PGA_TOURNAMENT_NAME_OVERRIDE_B || "Override Slot B",
          })
        : null,
    });
  }

  const tournaments = await fetchPgaSchedule({ fetchImpl, timeoutMs });
  return selectActiveSlots(tournaments, now);
}

/**
 * Resolves tournament display name by tournament ID from the cached schedule.
 */
export async function getTournamentNameById(tournamentId, options = {}) {
  if (!tournamentId) return null;
  const list = await fetchPgaSchedule(options).catch(() => []);
  const found = list.find((t) => t.tournamentId === tournamentId);
  return found ? found.name : null;
}
