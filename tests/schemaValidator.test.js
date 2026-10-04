import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  SchemaValidationError,
  validatePgaGraphQLResponse,
  validatePostPayload,
} from "../src/schemaValidator.js";

describe("validatePgaGraphQLResponse", () => {
  it("accepts valid PGA Tour GraphQL field payloads", () => {
    const res = validatePgaGraphQLResponse({
      data: {
        field: {
          players: [{ id: "28089", displayName: "Scheffler, Scottie" }],
          alternates: [],
        },
      },
    });
    assert.deepEqual(res, { valid: true, schemaVersion: "pga-graphql-v1" });
  });

  it("throws SchemaValidationError on GraphQL error arrays or missing player identity fields", () => {
    assert.throws(
      () => validatePgaGraphQLResponse({ errors: [{ message: "upstream timeout" }] }),
      SchemaValidationError
    );
    assert.throws(
      () => validatePgaGraphQLResponse({ data: { field: { players: "bad" } } }),
      /not an array/
    );
    assert.throws(
      () =>
        validatePgaGraphQLResponse({
          data: { field: { players: [{ displayName: "Missing ID" }] } },
        }),
      /missing required identity fields/
    );
  });
});

describe("validatePostPayload", () => {
  it("validates social post payloads and rejects missing text/id", () => {
    assert.deepEqual(validatePostPayload({ id: "1890001", text: "Field update posted." }), {
      valid: true,
      schemaVersion: "post-v1",
    });
    assert.throws(() => validatePostPayload({ id: "1" }), /missing valid string 'text'/);
    assert.throws(() => validatePostPayload(null), /not a valid object/);
  });
});
