/**
 * Production Schema Validator & Contract Protection Layer
 * Protects Golf-API against upstream breaking changes in PGA GraphQL APIs and X.com response objects.
 */

export class SchemaValidationError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = "SchemaValidationError";
    this.details = details;
  }
}

/**
 * Validates PGA Tour GraphQL API payload structure
 */
export function validatePgaGraphQLResponse(payload) {
  if (!payload || typeof payload !== "object") {
    throw new SchemaValidationError("PGA GraphQL response is empty or non-object", { payload });
  }

  // Check top-level errors array
  if (Array.isArray(payload.errors) && payload.errors.length > 0) {
    throw new SchemaValidationError("PGA GraphQL returned GraphQL errors array", { errors: payload.errors });
  }

  const data = payload.data || payload;
  if (!data || typeof data !== "object") {
    throw new SchemaValidationError("PGA GraphQL payload missing 'data' root field", { payload });
  }

  // Validate presence of player arrays if tournament field is present
  const tournament = data.tournament || data.field || data;
  if (tournament.players !== undefined && !Array.isArray(tournament.players)) {
    throw new SchemaValidationError("PGA GraphQL 'players' field is not an array", { players: tournament.players });
  }

  if (tournament.alternates !== undefined && !Array.isArray(tournament.alternates)) {
    throw new SchemaValidationError("PGA GraphQL 'alternates' field is not an array", { alternates: tournament.alternates });
  }

  // Validate player schema shape if players array exists
  if (Array.isArray(tournament.players) && tournament.players.length > 0) {
    const sample = tournament.players[0];
    if (typeof sample !== "object" || sample === null) {
      throw new SchemaValidationError("PGA GraphQL player item is not a valid object", { sample });
    }
    
    // Check required player properties (id or playerId, and displayName or player.displayName)
    const hasId = Boolean(sample.id || sample.playerId || (sample.player && sample.player.id));
    const hasName = Boolean(sample.displayName || sample.name || (sample.player && (sample.player.displayName || sample.player.firstName)));

    if (!hasId || !hasName) {
      throw new SchemaValidationError("PGA GraphQL player item missing required identity fields (id, name)", { sample });
    }
  }

  return { valid: true, schemaVersion: "pga-graphql-v1" };
}

/**
 * Validates Twitter / X.com API tweet object payload
 */
export function validateTwitterTweetObject(tweet) {
  if (!tweet || typeof tweet !== "object") {
    throw new SchemaValidationError("Tweet payload is not a valid object", { tweet });
  }

  const id = tweet.id || tweet.id_str;
  const text = tweet.text || tweet.full_text;

  if (!id || typeof id !== "string") {
    throw new SchemaValidationError("Tweet missing valid string 'id'", { tweet });
  }

  if (typeof text !== "string") {
    throw new SchemaValidationError("Tweet missing valid string 'text'", { tweet });
  }

  return { valid: true, schemaVersion: "twitter-tweet-v1" };
}
