/**
 * Dictionary mapping canonical golf tournament names to known short names, sponsor variants, and hashtags.
 */
export const TOURNAMENT_ALIASES = Object.freeze({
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
});

export const TOURNAMENT_STOP_WORDS = new Set([
  "the", "and", "at", "in", "by", "of", "for", "presented", "hosted", "open",
  "championship", "classic", "invitational", "tournament", "tour", "golf",
  "pga", "world", "cup", "challenge",
]);

const NORMALIZED_ALIASES = new Map(
  Object.entries(TOURNAMENT_ALIASES).map(([name, aliases]) => [name.toLowerCase(), aliases])
);

export function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Scores (0 to 100) how strongly a text mentions a given tournament name or known alias.
 */
export function getTournamentMatchScore(text, tournamentName) {
  if (!text || !tournamentName) return 0;
  const textLower = String(text).toLowerCase();
  const nameLower = String(tournamentName).toLowerCase();

  if (textLower.includes(nameLower)) {
    return 100;
  }

  const aliases = NORMALIZED_ALIASES.get(nameLower) || [];
  for (const alias of aliases) {
    const pattern = new RegExp(`(?:^|[\\W_])${escapeRegex(alias)}(?:$|[\\W_])`, "i");
    if (pattern.test(textLower)) {
      return 90;
    }
  }

  const brandWords = nameLower
    .split(/[\s\-_,]+/)
    .filter((word) => word.length > 2 && !TOURNAMENT_STOP_WORDS.has(word));
  if (brandWords.length === 0) return 0;

  let matchedWords = 0;
  for (const word of brandWords) {
    const pattern = new RegExp(`(?:^|[\\W_])${escapeRegex(word)}(?:$|[\\W_])`, "i");
    if (pattern.test(textLower)) {
      matchedWords += 1;
    }
  }

  if (matchedWords === brandWords.length) return 80;
  if (matchedWords > 0) return 70 * (matchedWords / brandWords.length);
  return 0;
}

/**
 * Checks whether two tournament labels refer to the same event using alias and brand scoring.
 */
export function areSameTournament(name1, name2) {
  if (!name1 || !name2) return false;
  if (String(name1).toLowerCase() === String(name2).toLowerCase()) return true;
  return getTournamentMatchScore(name1, name2) >= 50 || getTournamentMatchScore(name2, name1) >= 50;
}

/**
 * Returns the unique highest-scoring tournament above threshold (>= 50), or null on no match or tie.
 */
export function findBestMatchingTournament(text, tournaments) {
  if (!text || !Array.isArray(tournaments) || tournaments.length === 0) return null;
  let bestScore = 0;
  let leaders = [];

  for (const tournament of tournaments) {
    const name = typeof tournament === "string" ? tournament : tournament?.name;
    const score = getTournamentMatchScore(text, name);
    if (score > bestScore) {
      bestScore = score;
      leaders = [tournament];
    } else if (score > 0 && score === bestScore) {
      leaders.push(tournament);
    }
  }

  if (bestScore >= 50 && leaders.length === 1) {
    return Object.freeze({ tournament: leaders[0], score: bestScore });
  }
  return null;
}

/**
 * Checks whether a text snippet meets the threshold for a given tournament name.
 */
export function matchesTournament(text, tournamentName) {
  return getTournamentMatchScore(text, tournamentName) >= 50;
}
