// Which freshly computed scores differ from the saved ones. Pure: the functions and tests import it.
// Rescoring writes only these, so a run touches few rows and two runs at once rarely wait on each other.

export interface ScoreRow {
  listing_id: string;
  score: number;
  passes: boolean;
  near_miss: boolean;
  failed: string[] | null;
  per_person: unknown;
}

/** JSON with object keys sorted, so jsonb read back from Postgres (which reorders keys) compares equal. */
export function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}

const key = (r: ScoreRow) => stable([r.score, r.passes, r.near_miss, r.failed ?? [], r.per_person ?? null]);

/** The rows in next whose score, pass, near miss, reasons or per-person detail aren't already saved. */
export function changedScores<T extends ScoreRow>(next: T[], saved: ScoreRow[]): T[] {
  const was = new Map(saved.map((r) => [r.listing_id, key(r)]));
  return next.filter((r) => was.get(r.listing_id) !== key(r));
}
