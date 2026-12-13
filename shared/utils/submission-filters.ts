/**
 * The submissions view state (filters, sort) shared by the page and the server.
 * The server applies it in SQL (server/services/submissions-query.service.ts); the page keeps
 * it in the URL. The browser resolves date presets to a window so "today" is the user's day.
 */

export type PaymentFilter = "all" | "paid" | "awaiting" | "failed" | "free" | "group";
export type DatePreset = "any" | "today" | "7d" | "30d" | "custom";
export type DateField = "submittedAt" | "completedAt";
export type SubmissionSort =
  | "newest"
  | "oldest"
  | "paid_recent"
  | "updated"
  | "amount_desc"
  | "amount_asc"
  | "name_asc";

export interface SubmissionFilters {
  search: string;
  payment: PaymentFilter;
  dispatchStatus: "all" | "none" | "dispatched" | "delivered";
  checkin: "all" | "checked_in" | "not_checked_in";
  batchId: string;
  hasStoreItems: "all" | "yes" | "no";
  datePreset: DatePreset;
  dateField: DateField;
  /** yyyy-mm-dd, used when datePreset is "custom" */
  dateStart: string;
  dateEnd: string;
  amountMin: string;
  amountMax: string;
  sort: SubmissionSort;
}

export const defaultSubmissionFilters = (): SubmissionFilters => ({
  search: "",
  payment: "all",
  dispatchStatus: "all",
  checkin: "all",
  batchId: "all",
  hasStoreItems: "all",
  datePreset: "any",
  dateField: "submittedAt",
  dateStart: "",
  dateEnd: "",
  amountMin: "",
  amountMax: "",
  sort: "newest",
});

export const SORT_OPTIONS: { value: SubmissionSort; label: string }[] = [
  { value: "newest", label: "Newest submitted" },
  { value: "oldest", label: "Oldest submitted" },
  { value: "paid_recent", label: "Recently paid / completed" },
  { value: "updated", label: "Recently updated" },
  { value: "amount_desc", label: "Amount: high to low" },
  { value: "amount_asc", label: "Amount: low to high" },
  { value: "name_asc", label: "Name: A to Z" },
];

export const submitterName = (s: any): string => {
  if (s?.submitter?.name) return s.submitter.name;
  const nameField = s?.responses?.find(
    (r: any) => r.field?.type === "text" && /name/i.test(r.field?.label ?? ""),
  );
  return nameField?.value ?? "";
};

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** The date window a preset stands for, in the caller's local time. */
export const resolveDateWindow = (
  f: Pick<SubmissionFilters, "datePreset" | "dateStart" | "dateEnd">,
  now = new Date(),
): { from?: Date; to?: Date } => {
  switch (f.datePreset) {
    case "today":
      return { from: startOfDay(now) };
    case "7d":
      return { from: new Date(startOfDay(now).getTime() - 6 * 86_400_000) };
    case "30d":
      return { from: new Date(startOfDay(now).getTime() - 29 * 86_400_000) };
    case "custom": {
      const from = f.dateStart ? new Date(`${f.dateStart}T00:00:00`) : undefined;
      const to = f.dateEnd ? new Date(`${f.dateEnd}T23:59:59.999`) : undefined;
      return { from, to };
    }
    default:
      return {};
  }
};

/** Which filters differ from the defaults (sort is not a filter). */
export const activeFilterCount = (f: SubmissionFilters) => {
  const d = defaultSubmissionFilters();
  return (Object.keys(d) as (keyof SubmissionFilters)[]).filter(
    (k) =>
      k !== "sort" && k !== "dateField" && k !== "dateStart" && k !== "dateEnd" && f[k] !== d[k],
  ).length;
};

/** Serialise only non-default values, for the URL and the export request. */
export const filtersToQuery = (f: SubmissionFilters): Record<string, string> => {
  const d = defaultSubmissionFilters();
  const q: Record<string, string> = {};
  for (const k of Object.keys(d) as (keyof SubmissionFilters)[]) {
    if (f[k] !== d[k] && f[k] !== "") q[k] = String(f[k]);
  }
  return q;
};

/** Parse a query object back into filters, ignoring unknown or invalid values. */
export const filtersFromQuery = (query: Record<string, unknown>): SubmissionFilters => {
  const f = defaultSubmissionFilters();
  const pick = <K extends keyof SubmissionFilters>(k: K, allowed?: readonly string[]) => {
    const v = query[k];
    const s = Array.isArray(v) ? v[0] : v;
    if (typeof s !== "string" || s === "") return;
    if (allowed && !allowed.includes(s)) return;
    (f as any)[k] = s;
  };
  pick("search");
  pick("payment", ["all", "paid", "awaiting", "failed", "free", "group"]);
  pick("dispatchStatus", ["all", "none", "dispatched", "delivered"]);
  pick("checkin", ["all", "checked_in", "not_checked_in"]);
  pick("batchId");
  pick("hasStoreItems", ["all", "yes", "no"]);
  pick("datePreset", ["any", "today", "7d", "30d", "custom"]);
  pick("dateField", ["submittedAt", "completedAt"]);
  pick("dateStart");
  pick("dateEnd");
  pick("amountMin");
  pick("amountMax");
  pick(
    "sort",
    SORT_OPTIONS.map((o) => o.value),
  );
  return f;
};
