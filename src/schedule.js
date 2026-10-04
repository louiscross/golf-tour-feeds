import { logger } from "./logger.js";

// Cache in-memory schedule to avoid spamming pgatour.com
let scheduleCache = null;
let lastFetchedAt = 0;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

/**
 * Months abbreviation mapping to index
 */
const MONTHS = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11
};

/**
 * Parses display dates like "May 28 - 31" or "Jan 29 - Feb 1" with year
 */
export function parseTournamentDates(displayDate, yearStr) {
  if (!displayDate || !yearStr) return null;
  const year = Number.parseInt(yearStr, 10);

  // Match e.g. "Jan 29 - Feb 1" (crosses month boundary)
  const crossMatch = displayDate.trim().match(/^([A-Za-z]+)\s+(\d+)\s*-\s*([A-Za-z]+)\s+(\d+)$/);
  if (crossMatch) {
    const m1 = crossMatch[1].toLowerCase().slice(0, 3);
    const d1 = Number.parseInt(crossMatch[2], 10);
    const m2 = crossMatch[3].toLowerCase().slice(0, 3);
    const d2 = Number.parseInt(crossMatch[4], 10);

    if (MONTHS[m1] !== undefined && MONTHS[m2] !== undefined) {
      const startDate = new Date(Date.UTC(year, MONTHS[m1], d1, 8, 0, 0)); // Start Thu 8 AM UTC
      const endYear = (MONTHS[m2] < MONTHS[m1]) ? year + 1 : year;
      const endDate = new Date(Date.UTC(endYear, MONTHS[m2], d2, 23, 59, 59)); // End Sun 11:59 PM UTC
      return { startDate, endDate };
    }
  }

  // Match e.g. "May 28 - 31" (same month)
  const sameMatch = displayDate.trim().match(/^([A-Za-z]+)\s+(\d+)\s*-\s*(\d+)$/);
  if (sameMatch) {
    const m = sameMatch[1].toLowerCase().slice(0, 3);
    const d1 = Number.parseInt(sameMatch[2], 10);
    const d2 = Number.parseInt(sameMatch[3], 10);

    if (MONTHS[m] !== undefined) {
      const startDate = new Date(Date.UTC(year, MONTHS[m], d1, 8, 0, 0));
      const endDate = new Date(Date.UTC(year, MONTHS[m], d2, 23, 59, 59));
      return { startDate, endDate };
    }
  }

  return null;
}

/**
 * Calculates the Sunday 00:00 to Sunday 23:59 week window for a tournament
 */
export function getTournamentWeekWindow(startDate, endDate) {
  if (!startDate || !endDate) return null;

  // Sunday 00:00 UTC of pre-tournament week is exactly 4 days before Thursday
  const monitoringStart = new Date(startDate.getTime() - 4 * 24 * 60 * 60 * 1000);
  monitoringStart.setUTCHours(0, 0, 0, 0);

  // Sunday night of tournament week is the conclusion date end-of-day
  const monitoringEnd = new Date(endDate.getTime());
  monitoringEnd.setUTCHours(23, 59, 59, 999);

  return { monitoringStart, monitoringEnd };
}

/**
 * Scrapes and extracts the PGA Tour schedule using the preloaded Next.js block
 */
export async function fetchPgaSchedule() {
  const now = Date.now();
  if (scheduleCache && (now - lastFetchedAt < CACHE_TTL_MS)) {
    return scheduleCache;
  }

  logger.info("Fetching PGA Tour schedule from website...");
  try {
    const response = await fetch("https://www.pgatour.com/schedule", {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9"
      }
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${await response.text()}`);
    }

    const html = await response.text();
    const nextDataMatch = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
    if (!nextDataMatch) {
      throw new Error("Could not find __NEXT_DATA__ script tag in schedule HTML");
    }

    const parsed = JSON.parse(nextDataMatch[1].trim());
    const queries = parsed.props?.pageProps?.dehydratedState?.queries || [];
    const scheduleQuery = queries.find(q => Array.isArray(q.queryKey) && q.queryKey[0] === "schedule");
    
    const tournaments = scheduleQuery?.state?.data?.tournaments || [];
    if (tournaments.length === 0) {
      throw new Error("PGA preloaded schedule did not contain any tournaments");
    }

    // Process tournaments and attach parsed monitoring windows
    const processedTournaments = tournaments.map(t => {
      const parsedDates = parseTournamentDates(t.displayDate, t.year);
      const window = parsedDates ? getTournamentWeekWindow(parsedDates.startDate, parsedDates.endDate) : null;
      return {
        tournamentId: t.tournamentId,
        name: t.name,
        displayDate: t.displayDate,
        status: t.status,
        year: t.year,
        startDate: parsedDates?.startDate || null,
        endDate: parsedDates?.endDate || null,
        monitoringStart: window?.monitoringStart || null,
        monitoringEnd: window?.monitoringEnd || null
      };
    }).filter(t => t.tournamentId && t.startDate);

    scheduleCache = processedTournaments;
    lastFetchedAt = now;

    logger.info(`Successfully parsed ${scheduleCache.length} tournaments from PGA Tour schedule.`);
    return scheduleCache;
  } catch (error) {
    logger.error("Failed to fetch PGA Tour schedule", error);
    if (scheduleCache) {
      logger.warn("Using expired schedule cache fallback");
      return scheduleCache;
    }
    throw error;
  }
}

/**
 * Returns Slot A and Slot B tournaments dynamically based on calendar clock or overrides
 */
export async function getActiveSlots() {
  // 1. Manual Overrides Checks
  if (process.env.PGA_FIELD_ID_OVERRIDE_A || process.env.PGA_FIELD_ID_OVERRIDE_B) {
    logger.info("Calendar clock: Using manual field ID overrides from environment variables.");
    return {
      slotA: process.env.PGA_FIELD_ID_OVERRIDE_A ? {
        tournamentId: process.env.PGA_FIELD_ID_OVERRIDE_A,
        name: process.env.PGA_TOURNAMENT_NAME_OVERRIDE_A || "Manual Override Tournament Slot A"
      } : null,
      slotB: process.env.PGA_FIELD_ID_OVERRIDE_B ? {
        tournamentId: process.env.PGA_FIELD_ID_OVERRIDE_B,
        name: process.env.PGA_TOURNAMENT_NAME_OVERRIDE_B || "Manual Override Tournament Slot B"
      } : null
    };
  }

  // 2. Legacy config fallback if no overrides and no schedule is reachable
  let tournamentsList = [];
  try {
    tournamentsList = await fetchPgaSchedule();
  } catch (error) {
    logger.error("Schedule service failed to resolve. Falling back to default env variables.", error);
    return {
      slotA: {
        tournamentId: process.env.PGA_FIELD_ID || "R2026021",
        name: "Charles Schwab Challenge"
      },
      slotB: null
    };
  }

  const now = new Date();
  
  // Find all tournaments currently in their active monitoring window
  const activeTournaments = tournamentsList.filter(
    t => t.monitoringStart && t.monitoringEnd && now >= t.monitoringStart && now <= t.monitoringEnd
  );

  let slotA = null;
  let slotB = null;

  if (activeTournaments.length >= 2) {
    // Multiple tournaments active in current window (e.g. alternate-field events or Sunday overlap)
    slotA = activeTournaments[0];
    slotB = activeTournaments[1];
  } else if (activeTournaments.length === 1) {
    slotA = activeTournaments[0];
    // Find Slot B: the next chronologically upcoming tournament that isn't slotA
    const upcoming = tournamentsList.filter(
      t => t.monitoringStart && t.monitoringStart > now && t.tournamentId !== slotA.tournamentId
    );
    if (upcoming.length > 0) {
      slotB = upcoming[0];
    } else {
      const activeIndex = tournamentsList.indexOf(slotA);
      if (activeIndex !== -1 && activeIndex + 1 < tournamentsList.length) {
        slotB = tournamentsList[activeIndex + 1];
      }
    }
  } else {
    // If not in any tournament week window, find the first upcoming tournaments
    const upcoming = tournamentsList.filter(t => t.monitoringStart && now < t.monitoringStart);
    if (upcoming.length > 0) {
      slotA = upcoming[0];
      if (upcoming.length > 1) {
        slotB = upcoming[1];
      }
    } else {
      // End of season fallback: select the last tournament in schedule
      slotA = tournamentsList[tournamentsList.length - 1];
    }
  }

  return {
    slotA: slotA ? {
      tournamentId: slotA.tournamentId,
      name: slotA.name,
      displayDate: slotA.displayDate,
      startDate: slotA.startDate,
      endDate: slotA.endDate,
      monitoringStart: slotA.monitoringStart,
      monitoringEnd: slotA.monitoringEnd
    } : null,
    slotB: slotB ? {
      tournamentId: slotB.tournamentId,
      name: slotB.name,
      displayDate: slotB.displayDate,
      startDate: slotB.startDate,
      endDate: slotB.endDate,
      monitoringStart: slotB.monitoringStart,
      monitoringEnd: slotB.monitoringEnd
    } : null
  };
}

/**
 * Resolves tournament name by tournamentId / fieldId from schedule
 */
export async function getTournamentNameById(tournamentId) {
  if (!tournamentId) return null;
  const list = await fetchPgaSchedule().catch(() => []);
  const found = list.find(t => t.tournamentId === tournamentId);
  return found ? found.name : null;
}

