export type LookupWhat =
  | "total"
  | "person"
  | "group"
  | "turn"
  | "due"
  | "since"
  /** Names of everybody still open: who hasn't paid, whose repair isn't done */
  | "who"
  /** How many entries there are */
  | "count"
  /** Which one comes first, by its date or time */
  | "next"
  /** One box added up, when no total does that. `name` leaves only the entries about that person or thing. */
  | "sum";

export interface UseLookup {
  what: LookupWhat;
  ref?: string;
  name?: string;
  period?: "today" | "week" | "month" | "all";
}

export interface UncertainName {
  candidate: string;
  spoken: string;
  alternatives?: string[];
}

export interface UseEntry {
  values: Record<string, string | number | boolean>;
  direction?: "gave" | "got";
  item?: string;
  times?: number;
  /** Populated when a spoken name matched an existing name with uncertainty ("Ramesh?") */
  uncertain?: Record<string, UncertainName>;
}

export type UseAction =
  | { do: "add"; entries: UseEntry[] }
  | { do: "ask"; lookup: UseLookup; uncertainName?: UncertainName }
  | { do: "done"; name?: string; uncertainName?: UncertainName }
  | { do: "undo" }
  | { do: "yes" }
  | { do: "no" }
  | { do: "change" }
  | {
      do: "fix";
      values: Record<string, string | number | boolean>;
      direction?: "gave" | "got";
      item?: string;
      times?: number;
      uncertain?: Record<string, UncertainName>;
    }
  | { do: "unclear"; reason?: string };

export interface UseSayToken {
  text: string;
  lang: string;
  token: string;
}

export interface PendingEntryPayload {
  values: Record<string, string | number | boolean>;
  direction?: "gave" | "got";
  item?: string;
  times?: number;
}
