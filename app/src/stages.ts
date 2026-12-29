// Which column of the pipeline a listing sits in, and what the two stamps do to it. Pure, so it's
// tested on its own. "Stamped" isn't a stored stage: it's a listing someone has stamped that has no
// stage yet, so it needs no database change. Once both of you have stamped it, it's a shortlist.

import { STAGES, type Stage, type Verdict } from "./types.ts";

export type Column = "stamped" | Exclude<Stage, "new">;

/** The pipeline's columns, in order. Stamped comes first: it's where a listing starts. */
export const COLUMNS: [Column, string][] = [["stamped", "Stamped"], ...(STAGES.slice(1) as [Column, string][])];

/** The column a listing is in, or null when it isn't on the board (not stamped, no stage). */
export function columnOf(stage: Stage, mine: boolean, theirs: boolean): Column | null {
  if (stage !== "new") return stage;
  return mine || theirs ? "stamped" : null;
}

/** Whose stamp a stamped listing is still waiting for. Only a listing that hasn't moved on is waiting. */
export function waitingFor(stage: Stage, mine: boolean, theirs: boolean): "me" | "partner" | null {
  if (stage !== "new" || mine === theirs) return null;
  return theirs ? "me" : "partner";
}

/** What one of you has done with a listing. */
export interface Reaction { verdict: Verdict | null; stamped: boolean }

/**
 * Your turn: your partner has rated or stamped it (any rating, a No included) and you've done neither.
 * One you've since passed on in the pipeline has nothing left to decide.
 */
export function yourTurn(stage: Stage, mine: Reaction, theirs: Reaction): boolean {
  const reacted = (r: Reaction) => r.verdict != null || r.stamped;
  return stage !== "passed" && reacted(theirs) && !reacted(mine);
}

/** Both of you stamped it and it hasn't moved on: it becomes a shortlist. A listing already further along stays put. */
export const shouldShortlist = (stage: Stage, mine: boolean, theirs: boolean) => stage === "new" && mine && theirs;

/**
 * Where a listing goes in the "By rating" order, from both your verdicts (lower comes first). A Yes
 * from either of you counts as a Yes; it's only a No when you both said No.
 *   0 both Yes · 1 one Yes · 2 a Maybe · 3 nobody's rated it · 4 one No, the other hasn't rated · 5 both No
 */
export function ratingRank(a: Verdict | null, b: Verdict | null): number {
  const yes = Number(a === "yes") + Number(b === "yes");
  if (yes === 2) return 0;
  if (yes === 1) {                      // one Yes: then by the other rating, Maybe, none, No
    const other = a === "yes" ? b : a;
    return other === "maybe" ? 1 : !other ? 2 : 3;
  }
  if (a === "maybe" || b === "maybe") return 4;
  if (!a && !b) return 5;
  return a === "no" && b === "no" ? 7 : 6;
}

/**
 * Ratings strong enough to put a listing in Passing even when it misses one of your criteria:
 * a Yes from one of you, and a Yes or a Maybe from the other.
 */
export function ratedIn(a: Verdict | null, b: Verdict | null): boolean {
  return (a === "yes" && (b === "yes" || b === "maybe")) || (b === "yes" && a === "maybe");
}
