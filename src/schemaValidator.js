/**
 * Schema Validator and Contract Protection Layer
 * Guards downstream parsers against upstream changes in PGA GraphQL and social feed payloads.
 */

export class SchemaValidationError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = "SchemaValidationError";
    this.details = details;
  }
}

/**
 * Validates PGA Tour GraphQL API payload structure.
 */
export function validatePgaGraphQLResponse(payload) {
  if (!payload || typeof payload !== "object") {
    throw new SchemaValidationError("PGA GraphQL response is empty or non-object", { payload });
  }

  if (Array.isArray(payload.errors) && payload.errors.length > 0) {
    throw new SchemaValidationError("PGA GraphQL returned GraphQL errors array", {
      errors: payload.errors,
    });
  }

  const data = payload.data || payload;
  if (!data || typeof data !== "object") {
    throw new SchemaValidationError("PGA GraphQL payload missing 'data' root field", { payload });
  }

  const tournament = data.tournament || data.field || data;
  if (tournament.players !== undefined && !Array.isArray(tournament.players)) {
    throw new SchemaValidationError("PGA GraphQL 'players' field is not an array", {
      players: tournament.players,
    });
  }

  if (tournament.alternates !== undefined && !Array.isArray(tournament.alternates)) {
    throw new SchemaValidationError("PGA GraphQL 'alternates' field is not an array", {
      alternates: tournament.alternates,
    });
  }

  if (Array.isArray(tournament.players) && tournament.players.length > 0) {
    const sample = tournament.players[0];
    if (typeof sample !== "object" || sample === null) {
      throw new SchemaValidationError("PGA GraphQL player item is not a valid object", { sample });
    }
    const hasId = Boolean(sample.id || sample.playerId || (sample.player && sample.player.id));
    const hasName = Boolean(
      sample.displayName ||
        sample.name ||
        (sample.player && (sample.player.displayName || sample.player.firstName))
    );
    if (!hasId || !hasName) {
      throw new SchemaValidationError(
        "PGA GraphQL player item missing required identity fields (id, name)",
        { sample }
      );
    }
  }

  return Object.freeze({ valid: true, schemaVersion: "pga-graphql-v1" });
}

/**
 * Validates social feed post payload shape.
 */
export function validatePostPayload(post) {
  if (!post || typeof post !== "object") {
    throw new SchemaValidationError("Post payload is not a valid object", { post });
  }

  const id = post.id || post.id_str;
  const text = post.text || post.full_text;

  if (!id || typeof id !== "string") {
    throw new SchemaValidationError("Post missing valid string 'id'", { post });
  }
  if (typeof text !== "string") {
    throw new SchemaValidationError("Post missing valid string 'text'", { post });
  }

  return Object.freeze({ valid: true, schemaVersion: "post-v1" });
}

export const validateTwitterTweetObject = validatePostPayload;
