import type { AppDoc } from "./parts.js";
import type { UncertainName, UseAction, UseLookup, UseSayToken } from "./use-types.js";

/** One row found in what a person said or in their notebook page. Nothing is saved until they keep it. */
export interface TellRow {
  /** A part id, "main" for a plain app, or "people" for a lasting fact about a person */
  part: string;
  /**
   * "add" is a new record. "update" changes the newest record of the same person
   * (or same first text box) in that part; when none exists the phone adds it.
   * People rows are always merged by name.
   */
  mode: "add" | "update";
  values: Record<string, string | number | boolean>;
  direction?: "gave" | "got";
  item?: string;
  times?: number;
  /** For timer parts: spoken or preset duration in seconds to start on Keep all (never saved as a record). */
  seconds?: number;
  /**
   * A debt that was only worked out from a payment ("Ravi paid 300" as due 300 and paid 300).
   * The phone leaves it out when Ravi already owes that much.
   */
  assumed?: boolean;
  /** For jobs parts: already finished */
  done?: boolean;
  /** Boxes the reader wasn't sure about. Highlight them and let the person fix them. */
  unsure?: string[];
  uncertain?: Record<string, UncertainName>;
  /** Set on the phone before the check list when an update has multiple candidates: date of the entry that will change. */
  targetDate?: string;
}

export interface TellRename {
  from: string;
  to: string;
}

/** POST /api/tell, JSON: { appId, text, names: string[] (people already in any part), hasRecords: string[] (part ids that hold records), today } */
export interface TellReply {
  ok: true;
  heard: string;
  /** Set when the design changed: the new app, already stored under a new id */
  design?: { id: string; spec: AppDoc; publicOrigin?: string | null };
  rows: TellRow[];
  renames: TellRename[];
  /** One or two short lines in the person's language: what was done */
  did: string[];
  /** One short question about something missing, in the person's language */
  ask?: string;
  /** Things the person said that could not be used, in their language. Always shown. */
  unused?: string[];
  /** Ticket to have one sentence made on the phone read aloud */
  voice?: string;
  /** A short command or question meant for one part: handle it like an answer from /api/use, with no check list */
  command?: {
    part: string;
    action: UseAction;
    say?: UseSayToken;
    answerTicket?: string;
    /** "How many boxes went, and who is first tomorrow?": everything they asked, in that order */
    asks?: { part: string; lookup: UseLookup }[];
  };
}
