import { fetchPgaSchedule } from "./schedule.js";
import { logger } from "./logger.js";

/**
 * Official tournament alias dictionary mapping tournament display names
 * to explicit brand keywords, hashtags, and X handles.
 */
export const TOURNAMENT_ALIASES = {
  "3M Open": ["3m open", "3m", "3mopen"],
  "Rocket Classic": ["rocket mortgage", "rocket classic", "rocketclassic"],
  "U.S. Open": ["u.s. open", "us open", "usopengolf"],
  "The Open Championship": ["the open championship", "the open", "british open", "theopen"],
  "PGA Championship": ["pga championship", "pga champ", "pgachamp"],
  "TOUR Championship": ["tour championship", "tourchamp"],
  "THE PLAYERS Championship": ["the players", "players championship", "theplayers"],
  "the Memorial Tournament presented by Workday": ["memorial tournament", "memorial", "memorialgolf"],
  "The Memorial Tournament": ["memorial tournament", "memorial", "memorialgolf"],
  "Charles Schwab Challenge": ["charles schwab", "schwab challenge", "schwab"],
  "WM Phoenix Open": ["wm phoenix open", "wm open", "phoenix open", "wmphoenixopen"],
  "Corales Puntacana Championship": ["corales puntacana", "corales", "coraleschamp"],
  "AT&T Pebble Beach Pro-Am": ["pebble beach", "pebble pro-am"],
  "The Genesis Invitational": ["genesis invitational"],
  "Genesis Scottish Open": ["scottish open", "genesis scottish"],
  "John Deere Classic": ["john deere classic", "john deere", "jdclassic"],
  "RBC Canadian Open": ["rbc canadian open", "canadian open", "rbc canadian", "rbccanadianopen"],
  "RBC Heritage": ["rbc heritage", "heritage"],
  "THE CJ CUP Byron Nelson": ["byron nelson", "cj cup"],
  "Zurich Classic of New Orleans": ["zurich classic", "zurich"],
  "Texas Children's Houston Open": ["houston open", "texas children"],
  "Valero Texas Open": ["valero texas open", "valero"],
  "Arnold Palmer Invitational presented by Mastercard": ["arnold palmer", "palmer invitational"],
  "Cognizant Classic in The Palm Beaches": ["cognizant classic", "cognizant"],
  "ONEflight Myrtle Beach Classic": ["myrtle beach classic", "myrtle beach"],
  "PGA TOUR Q-School presented by Korn Ferry": ["q-school", "q school"],
  "Hero World Challenge": ["hero world challenge", "hero world"],
  "Butterfield Bermuda Championship": ["bermuda championship", "bermuda"],
  "VidantaWorld Mexico Open": ["mexico open", "vidanta"],
  "World Wide Technology Championship": ["world wide technology", "wwt"]
};

/**
 * Common generic words that must be excluded when dynamically evaluating brand words
 * to prevent false positives across PGA announcements.
 */
export const TOURNAMENT_STOP_WORDS = new Set([
  "the", "presented", "by", "in", "of", "at", "and", "on", "with", "for",
  "tournament", "challenge", "open", "classic", "championship", "invitational", "playoffs",
  "pga", "tour", "golf", "comms", "field", "update", "statement", "news", "report", "cup", "pro-am"
]);

export function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Calculates a match score (0 - 100) determining how strongly a tweet text matches a tournament.
 */
export function getTournamentMatchScore(text, tournamentName) {
  if (!text || !tournamentName) return 0;
  const textLower = text.toLowerCase();
  const nameLower = tournamentName.toLowerCase();

  // 1. Direct full name match
  if (textLower.includes(nameLower)) {
    return 100;
  }

  // 2. Check explicit alias table
  const aliases = TOURNAMENT_ALIASES[tournamentName] || [];
  for (const alias of aliases) {
    const pattern = new RegExp(`(?:^|[\\W_])${escapeRegex(alias)}(?:$|[\\W_])`, "i");
    if (pattern.test(textLower)) {
      return 90;
    }
  }

  // 3. Dynamic brand word matching (filtered by stop words)
  const words = nameLower.split(/[\s\-_,]+/);
  const brandWords = words.filter(w => w.length > 2 && !TOURNAMENT_STOP_WORDS.has(w));

  if (brandWords.length === 0) {
    return 0;
  }

  let matchedBrandWords = 0;
  for (const bw of brandWords) {
    const pattern = new RegExp(`(?:^|[\\W_])${escapeRegex(bw)}(?:$|[\\W_])`, "i");
    if (pattern.test(textLower)) {
      matchedBrandWords++;
    }
  }

  if (matchedBrandWords === brandWords.length && brandWords.length > 0) {
    return 80;
  } else if (matchedBrandWords > 0) {
    return 70 * (matchedBrandWords / brandWords.length);
  }

  return 0;
}

/**
 * Checks whether two tournament names refer to the same canonical tournament.
 */
export function areSameTournament(name1, name2) {
  if (!name1 || !name2) return false;
  const n1 = name1.toLowerCase();
  const n2 = name2.toLowerCase();
  if (n1 === n2) return true;
  return getTournamentMatchScore(n1, name2) >= 50 || getTournamentMatchScore(n2, n1) >= 50;
}

/**
 * Evaluates a list of candidate tournaments against text and returns the single highest-scoring match.
 * Returns null if no match scores >= 50 or if there is an ambiguous tie.
 */
export function findBestMatchingTournament(text, tournaments) {
  if (!tournaments || tournaments.length === 0) return null;
  let bestScore = 0;
  let bestTournaments = [];

  for (const t of tournaments) {
    const name = typeof t === "string" ? t : t.name;
    const score = getTournamentMatchScore(text, name);
    if (score > bestScore) {
      bestScore = score;
      bestTournaments = [t];
    } else if (score > 0 && score === bestScore) {
      bestTournaments.push(t);
    }
  }

  if (bestScore >= 50 && bestTournaments.length === 1) {
    return { tournament: bestTournaments[0], score: bestScore };
  }

  return null;
}

/**
 * Checks if a tweet text specifically refers to a given tournament name.
 */
export function isTweetForTournament(text, tournamentName) {
  return getTournamentMatchScore(text, tournamentName) >= 50;
}

/**
 * Filters the list of active players by checking if the tweet explicitly mentions
 * one of the active tournaments or any tournament in the entire PGA Tour schedule.
 */
export async function filterPlayersByTweetTournament(text, players, authorUsername = null) {
  if (!players || players.length === 0) return [];
  const activeTournaments = Array.from(new Set(players.map(p => p.tournamentName)));

  // 1. Try matching against active tournaments first
  const activeObjList = activeTournaments.map(name => ({ name }));
  const activeMatch = findBestMatchingTournament(text, activeObjList);
  if (activeMatch) {
    const targetName = activeMatch.tournament.name;
    logger.info(`Filtering active players to explicitly mentioned active tournament: ${targetName}`);
    return players.filter(p => areSameTournament(p.tournamentName, targetName));
  }

  // 2. Try matching against full PGA schedule
  try {
    const fullSchedule = await fetchPgaSchedule();
    if (fullSchedule && fullSchedule.length > 0) {
      const match = findBestMatchingTournament(text, fullSchedule);
      if (match) {
        const targetName = match.tournament.name;
        const filtered = players.filter(p => areSameTournament(p.tournamentName, targetName));
        if (filtered.length > 0) {
          logger.info(`Filtering active players to explicitly mentioned schedule tournament: ${targetName}`);
          return filtered;
        }
        // Target tournament is in schedule, but none of active players are in it.
        // Return empty array to force Global Players Registry fallback to run!
        return [];
      }
    }
  } catch (err) {
    logger.error("Failed to fetch full PGA schedule for filtering", err);
  }

  // 3. Fallback: if no tournament specifically matched, return all players
  return players;
}

/**
 * Resolves which tournament ID in active slots or full PGA Tour schedule a tweet belongs to.
 */
export async function resolveTournamentForTweet(text, activeSlots = [], authorUsername = null) {
  if (!activeSlots || activeSlots.length === 0) return "Unknown";

  // 1. Check active slots directly
  const activeMatch = findBestMatchingTournament(text, activeSlots);
  if (activeMatch) {
    return activeMatch.tournament.tournamentId || activeMatch.tournament.id;
  }

  // 2. Check full PGA Tour schedule
  try {
    const fullSchedule = await fetchPgaSchedule();
    if (fullSchedule && fullSchedule.length > 0) {
      const scheduleMatch = findBestMatchingTournament(text, fullSchedule);
      if (scheduleMatch) {
        return scheduleMatch.tournament.tournamentId || scheduleMatch.tournament.id;
      }
    }
  } catch (err) {
    logger.error("Failed to resolve tournament from full schedule", err);
  }

  // 3. Default fallback to primary active slot
  return activeSlots[0]?.tournamentId || "Unknown";
}
