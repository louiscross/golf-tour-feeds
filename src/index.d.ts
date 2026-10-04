export interface QueryablePool {
  query(sql: string, params?: readonly unknown[]): Promise<{ rows?: ReadonlyArray<Record<string, unknown>> }>;
}

export function hashKeyToInt31(keyStr: string): number;
export function tryAcquireAdvisoryLock(keyStr: string, pool?: QueryablePool | null): Promise<boolean>;
export function releaseAdvisoryLock(keyStr: string, pool?: QueryablePool | null): Promise<void>;
export function withAdvisoryLock<T>(
  keyStr: string,
  taskFn: () => Promise<T> | T,
  pool?: QueryablePool | null
): Promise<{ readonly acquired: boolean; readonly value: T | undefined }>;

export function createAdvisoryLocker(pool?: QueryablePool | null): {
  readonly tryAcquire: (keyStr: string) => Promise<boolean>;
  readonly release: (keyStr: string) => Promise<void>;
  readonly withLock: <T>(
    keyStr: string,
    taskFn: () => Promise<T> | T
  ) => Promise<{ readonly acquired: boolean; readonly value: T | undefined }>;
};

export function convertDisplayName(displayName: string): string;

export class SchemaValidationError extends Error {
  readonly details: Record<string, unknown>;
}

export function validatePgaGraphQLResponse(payload: unknown): {
  readonly valid: true;
  readonly schemaVersion: "pga-graphql-v1";
};
export function validatePostPayload(post: unknown): {
  readonly valid: true;
  readonly schemaVersion: "post-v1";
};

export function parseTournamentDates(
  displayDate: string,
  yearStr: string | number
): { readonly startDate: Date; readonly endDate: Date } | null;

export function getTournamentWeekWindow(
  startDate: Date,
  endDate: Date
): { readonly monitoringStart: Date; readonly monitoringEnd: Date } | null;

export interface ParsedTournament {
  readonly tournamentId: string;
  readonly name: string;
  readonly displayDate: string;
  readonly status: string | null;
  readonly year: number | string | null;
  readonly startDate: Date | null;
  readonly endDate: Date | null;
  readonly monitoringStart: Date | null;
  readonly monitoringEnd: Date | null;
}

export function parsePgaScheduleHtml(html: string): readonly ParsedTournament[];
export function selectActiveSlots(
  tournaments: readonly ParsedTournament[],
  now?: Date
): { readonly slotA: ParsedTournament | null; readonly slotB: ParsedTournament | null };

export function getTournamentMatchScore(text: string, tournamentName: string): number;
export function areSameTournament(name1: string, name2: string): boolean;
export function findBestMatchingTournament<T extends string | { name: string }>(
  text: string,
  tournaments: readonly T[]
): { readonly tournament: T; readonly score: number } | null;
export function matchesTournament(text: string, tournamentName: string): boolean;

export function parseActiveSlugFromHtml(html: string): string | null;
export function parseLpgaLeaderboardHtml(html: string, slug?: string): {
  readonly tournament: {
    readonly name: string;
    readonly tournamentId: string | null;
    readonly tournamentCode: string | null;
    readonly slug: string;
  };
  readonly totalPlayers: number;
  readonly entries: readonly Record<string, unknown>[];
};
export function formatLeaderboardTable(
  data: ReturnType<typeof parseLpgaLeaderboardHtml>,
  limit?: number
): string;
