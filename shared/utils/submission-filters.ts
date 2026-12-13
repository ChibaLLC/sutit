/**
 * Filtering and sorting for a form's submissions. Shared by the submissions page and the
 * Excel export so an export always contains exactly the rows on screen, in the same order.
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

/** Payment state of a row; `totals` comes from computeSubmissionTotals on the server. */
export const paymentState = (s: any): Exclude<PaymentFilter, "all"> => {
  const status = s?.totals?.paymentStatus;
  if (status === "paid" || status === "free" || status === "failed" || status === "group")
    return status;
  return "awaiting"; // unpaid or partially paid
};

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

const dateOf = (s: any, field: DateField) => {
  const v = field === "completedAt" ? s?.completedAt : s?.submittedAt;
  return v ? new Date(v).getTime() : null;
};

const amountOf = (s: any) => Number(s?.totals?.total ?? s?.pricePaid ?? 0) || 0;

const matchesSearch = (s: any, term: string) => {
  const haystack = [
    s.id,
    s.submitter?.name,
    s.submitter?.email,
    s.metadata?.tokenData?.phoneNumber,
    ...(s.responses ?? []).map((r: any) => r.value),
    ...(s.payments ?? []).map((p: any) => p.payment?.receiptNumber),
    ...(s.storeResponses ?? []).map((r: any) => r.item?.name),
  ];
  return haystack.some((v) => v != null && String(v).toLowerCase().includes(term));
};

/**
 * Applies every filter except `payment` (so payment tabs can show live counts),
 * unless `includePayment` is true.
 */
export function filterSubmissions<T = any>(
  rows: T[],
  f: SubmissionFilters,
  window: { from?: Date; to?: Date } = resolveDateWindow(f),
  includePayment = true,
): T[] {
  const term = f.search.trim().toLowerCase();
  const min = f.amountMin === "" ? null : Number(f.amountMin);
  const max = f.amountMax === "" ? null : Number(f.amountMax);
  const from = window.from?.getTime();
  const to = window.to?.getTime();

  return rows.filter((s: any) => {
    if (includePayment && f.payment !== "all" && paymentState(s) !== f.payment) return false;
    if (term && !matchesSearch(s, term)) return false;
    if (f.dispatchStatus !== "all" && (s.dispatch?.status ?? "none") !== f.dispatchStatus)
      return false;
    if (f.checkin !== "all") {
      const checkedIn = !!s.metadata?.checkin?.checkedInAt;
      if (checkedIn !== (f.checkin === "checked_in")) return false;
    }
    if (f.batchId !== "all") {
      if (f.batchId === "unbatched" ? !!s.dispatch?.batchId : s.dispatch?.batchId !== f.batchId)
        return false;
    }
    if (f.hasStoreItems !== "all" && s.storeResponses?.length > 0 !== (f.hasStoreItems === "yes"))
      return false;
    if (from != null || to != null) {
      const d = dateOf(s, f.dateField);
      if (d == null) return false;
      if (from != null && d < from) return false;
      if (to != null && d > to) return false;
    }
    if (min != null && !Number.isNaN(min) && amountOf(s) < min) return false;
    if (max != null && !Number.isNaN(max) && amountOf(s) > max) return false;
    return true;
  });
}

export function sortSubmissions<T = any>(rows: T[], sort: SubmissionSort): T[] {
  const time = (v: any) => (v ? new Date(v).getTime() : -Infinity);
  const out = [...rows];
  const by: Record<SubmissionSort, (a: any, b: any) => number> = {
    newest: (a, b) => time(b.submittedAt) - time(a.submittedAt),
    oldest: (a, b) => time(a.submittedAt) - time(b.submittedAt),
    // Unpaid/incomplete rows go last, then newest submitted among them.
    paid_recent: (a, b) =>
      time(b.completedAt) - time(a.completedAt) || time(b.submittedAt) - time(a.submittedAt),
    updated: (a, b) => time(b.updatedAt) - time(a.updatedAt),
    amount_desc: (a, b) => amountOf(b) - amountOf(a) || time(b.submittedAt) - time(a.submittedAt),
    amount_asc: (a, b) => amountOf(a) - amountOf(b) || time(b.submittedAt) - time(a.submittedAt),
    name_asc: (a, b) =>
      (submitterName(a) || "￿").localeCompare(submitterName(b) || "￿", undefined, {
        sensitivity: "base",
      }),
  };
  return out.sort(by[sort] ?? by.newest);
}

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
