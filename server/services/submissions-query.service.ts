import { sql, type SQL } from "drizzle-orm";
import type { SubmissionFilters, SubmissionSort } from "~~/shared/utils/submission-filters";

import db from "../db";
import { getSubmissionsWithRelations } from "./submissions.service";

/**
 * Server-side filtering, sorting and pagination for a form's submissions.
 *
 * Step 1 runs one light SQL query per need (page of ids, tab counts, summary) over a CTE that
 * derives each submission's money and payment state. Step 2 loads the full relations
 * (answers, products, payments, dispatch...) only for the ids on the requested page.
 *
 * The payment-state rules mirror computeSubmissionTotals() in submissions.service.ts.
 */

export const PAGE_SIZES = [10, 25, 50, 100] as const;
export const DEFAULT_PAGE_SIZE = 25;
/** Hard cap for "export all" so one request cannot pull an unbounded data set. */
export const MAX_EXPORT_ROWS = 20_000;

export interface DateWindow {
  from?: Date;
  to?: Date;
}

const num = (v: unknown) => Number(v ?? 0) || 0;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Every non-deleted submission of the form with the columns filters and sorting need. */
const classifiedCte = (formId: string) => sql`
  base AS (
    SELECT
      s.id, s.status::text AS status, s.submitted_at, s.completed_at, s.updated_at,
      u.email,
      s.metadata->'tokenData'->>'phoneNumber' AS phone,
      COALESCE(u.name, (
        SELECT fr.value FROM field_responses fr
        JOIN form_fields ff ON ff.id = fr.field_id
        WHERE fr.submission_id = s.id AND ff.field_type = 'text' AND ff.label ILIKE '%name%'
        ORDER BY ff.order_index LIMIT 1
      )) AS name,
      COALESCE(sr.products_total, 0) AS products_total,
      COALESCE(sr.item_count, 0) > 0 AS has_products,
      COALESCE(s.price_paid, COALESCE(sr.products_total, 0)) AS total,
      COALESCE(p.amount_paid, 0) AS amount_paid,
      COALESCE(p.payment_count, 0) AS payment_count,
      p.latest_status,
      EXISTS (SELECT 1 FROM form_group_members gm WHERE gm.submission_id = s.id) AS in_group,
      d.status AS dispatch_status,
      d.batch_id,
      (s.metadata->'checkin'->>'checkedInAt') IS NOT NULL AS checked_in,
      s.metadata->'checkin'->>'passSmsSentAt' IS NOT NULL AS pass_sms_sent,
      s.metadata->'checkin'->>'distanceSmsSentAt' IS NOT NULL AS distance_sms_sent
    FROM form_submissions s
    LEFT JOIN "user" u ON u.id = s.submitter_id
    LEFT JOIN LATERAL (
      SELECT SUM(total) AS products_total, COUNT(*) AS item_count
      FROM store_responses WHERE submission_id = s.id
    ) sr ON true
    LEFT JOIN LATERAL (
      SELECT
        SUM(pm.amount) FILTER (WHERE pm.status = 'completed') AS amount_paid,
        COUNT(*) AS payment_count,
        (array_agg(pm.status::text ORDER BY pm.created_at DESC))[1] AS latest_status
      FROM form_payments fp JOIN payments pm ON pm.id = fp.payment_id
      WHERE fp.submission_id = s.id
    ) p ON true
    LEFT JOIN LATERAL (
      SELECT status::text AS status, batch_id FROM dispatches
      WHERE submission_id = s.id ORDER BY created_at DESC LIMIT 1
    ) d ON true
    WHERE s.form_id = ${formId} AND s.deleted_at IS NULL
  ),
  classified AS (
    SELECT *, CASE
      WHEN total <= 0 THEN 'free'
      WHEN amount_paid >= total THEN 'paid'
      WHEN amount_paid > 0 THEN 'partial'
      WHEN payment_count = 0 AND in_group THEN 'group'
      WHEN status = 'failed_payment' OR latest_status IN ('failed', 'cancelled') THEN 'failed'
      ELSE 'unpaid'
    END AS payment_state
    FROM base
  )`;

/** WHERE conditions for every filter except the payment tab. */
const filterConditions = (formId: string, f: SubmissionFilters, window: DateWindow): SQL[] => {
  const where: SQL[] = [sql`true`];

  const term = f.search.trim();
  if (term) {
    const pattern = `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    where.push(sql`(
      c.id::text ILIKE ${pattern} OR c.name ILIKE ${pattern} OR c.email ILIKE ${pattern}
      OR c.phone ILIKE ${pattern}
      OR EXISTS (SELECT 1 FROM field_responses fr WHERE fr.submission_id = c.id AND fr.value ILIKE ${pattern})
      OR EXISTS (SELECT 1 FROM form_payments fp JOIN payments pm ON pm.id = fp.payment_id
                 WHERE fp.submission_id = c.id AND pm.receipt_number ILIKE ${pattern})
      OR EXISTS (SELECT 1 FROM store_responses r JOIN store_items si ON si.id = r.store_item_id
                 WHERE r.submission_id = c.id AND si.name ILIKE ${pattern})
    )`);
  }

  if (f.dispatchStatus === "none") where.push(sql`c.dispatch_status IS NULL`);
  else if (f.dispatchStatus !== "all") where.push(sql`c.dispatch_status = ${f.dispatchStatus}`);

  if (f.checkin === "checked_in") where.push(sql`c.checked_in`);
  else if (f.checkin === "not_checked_in") where.push(sql`NOT c.checked_in`);

  if (f.batchId === "unbatched") where.push(sql`c.batch_id IS NULL`);
  else if (f.batchId !== "all") {
    // An invalid id cannot match anything; don't let it reach the uuid cast.
    where.push(UUID_RE.test(f.batchId) ? sql`c.batch_id = ${f.batchId}::uuid` : sql`false`);
  }

  if (f.hasStoreItems === "yes") where.push(sql`c.has_products`);
  else if (f.hasStoreItems === "no") where.push(sql`NOT c.has_products`);

  const dateCol = f.dateField === "completedAt" ? sql`c.completed_at` : sql`c.submitted_at`;
  if (window.from) where.push(sql`${dateCol} >= ${window.from.toISOString()}::timestamptz`);
  if (window.to) where.push(sql`${dateCol} <= ${window.to.toISOString()}::timestamptz`);

  const min = f.amountMin === "" ? NaN : Number(f.amountMin);
  const max = f.amountMax === "" ? NaN : Number(f.amountMax);
  if (!Number.isNaN(min)) where.push(sql`c.total >= ${min}`);
  if (!Number.isNaN(max)) where.push(sql`c.total <= ${max}`);

  return where;
};

const paymentCondition = (payment: SubmissionFilters["payment"]): SQL => {
  if (payment === "all") return sql`true`;
  if (payment === "awaiting") return sql`c.payment_state IN ('unpaid', 'partial')`;
  return sql`c.payment_state = ${payment}`;
};

// Whitelisted ORDER BY clauses; ids break ties so pages never overlap.
const ORDER_BY: Record<SubmissionSort, SQL> = {
  newest: sql`c.submitted_at DESC, c.id`,
  oldest: sql`c.submitted_at ASC, c.id`,
  paid_recent: sql`c.completed_at DESC NULLS LAST, c.submitted_at DESC, c.id`,
  updated: sql`c.updated_at DESC, c.id`,
  amount_desc: sql`c.total DESC, c.submitted_at DESC, c.id`,
  amount_asc: sql`c.total ASC, c.submitted_at DESC, c.id`,
  name_asc: sql`lower(c.name) ASC NULLS LAST, c.submitted_at DESC, c.id`,
};

const run = async (query: SQL) => (await db.execute(query)).rows as any[];

/** Ids of the matching submissions in display order. Pass no limit to get them all. */
export async function getFilteredSubmissionIds(
  formId: string,
  f: SubmissionFilters,
  window: DateWindow,
  limit?: number,
  offset = 0,
) {
  const where = sql.join(
    [...filterConditions(formId, f, window), paymentCondition(f.payment)],
    sql` AND `,
  );
  const rows = await run(sql`
    WITH ${classifiedCte(formId)}
    SELECT c.id FROM classified c
    WHERE ${where}
    ORDER BY ${ORDER_BY[f.sort] ?? ORDER_BY.newest}
    ${limit != null ? sql`LIMIT ${limit} OFFSET ${offset}` : sql``}`);
  return rows.map((r) => String(r.id));
}

export async function querySubmissions(
  formId: string,
  f: SubmissionFilters,
  window: DateWindow,
  page: number,
  pageSize: number,
) {
  const filtersOnly = sql.join(filterConditions(formId, f, window), sql` AND `);
  const withPayment = sql.join(
    [...filterConditions(formId, f, window), paymentCondition(f.payment)],
    sql` AND `,
  );

  const [tabRows, summaryRows, audienceRows] = await Promise.all([
    // Tab counts ignore the payment filter so every tab shows what it would contain.
    run(sql`
      WITH ${classifiedCte(formId)}
      SELECT c.payment_state, COUNT(*) AS count FROM classified c
      WHERE ${filtersOnly} GROUP BY 1`),
    // Stat cards describe exactly the rows being listed (all pages).
    run(sql`
      WITH ${classifiedCte(formId)}
      SELECT
        COUNT(*) AS total,
        COUNT(*) FILTER (WHERE c.status = 'completed') AS completed,
        COUNT(*) FILTER (WHERE c.status IN ('pending', 'processing')) AS pending,
        COUNT(*) FILTER (WHERE c.payment_state = 'failed') AS failed_payment,
        COALESCE(SUM(GREATEST(c.total - c.amount_paid, 0)) FILTER (WHERE c.payment_state = 'failed'), 0) AS failed_amount,
        COUNT(*) FILTER (WHERE c.payment_state IN ('unpaid', 'partial')) AS awaiting_payment,
        COALESCE(SUM(GREATEST(c.total - c.amount_paid, 0)) FILTER (WHERE c.payment_state IN ('unpaid', 'partial')), 0) AS outstanding,
        COALESCE(SUM(c.amount_paid), 0) AS revenue,
        COALESCE(SUM(LEAST(c.amount_paid, c.products_total)), 0) AS product_revenue,
        COUNT(*) FILTER (WHERE c.has_products) AS with_products,
        COUNT(*) FILTER (WHERE c.has_products AND c.dispatch_status IS NULL) AS pending_dispatch,
        COUNT(*) FILTER (WHERE c.dispatch_status = 'dispatched') AS dispatched,
        COUNT(*) FILTER (WHERE c.dispatch_status = 'delivered') AS delivered,
        COUNT(*) FILTER (WHERE c.checked_in) AS checked_in
      FROM classified c WHERE ${withPayment}`),
    // Whole-form numbers (unfiltered): total responses and who the SMS actions would reach.
    run(sql`
      WITH ${classifiedCte(formId)}
      SELECT
        COUNT(*) AS all_total,
        COUNT(*) FILTER (WHERE c.status = 'completed') AS pass_all,
        COUNT(*) FILTER (WHERE c.status = 'completed' AND NOT c.pass_sms_sent) AS pass_unsent,
        COUNT(*) FILTER (WHERE c.status = 'completed' AND c.checked_in) AS distance_all,
        COUNT(*) FILTER (WHERE c.status = 'completed' AND c.checked_in AND NOT c.distance_sms_sent) AS distance_unsent
      FROM classified c`),
  ]);

  const s = summaryRows[0] ?? {};
  const total = num(s.total);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);

  const ids = await getFilteredSubmissionIds(
    formId,
    f,
    window,
    pageSize,
    (safePage - 1) * pageSize,
  );
  const data = ids.length ? await getSubmissionsWithRelations(formId, ids) : [];

  const counts: Record<string, number> = { all: 0 };
  for (const row of tabRows) {
    const state = String(row.payment_state);
    const n = num(row.count);
    counts.all += n;
    // The "awaiting" tab covers unpaid and part-paid.
    const key = state === "unpaid" || state === "partial" ? "awaiting" : state;
    counts[key] = (counts[key] ?? 0) + n;
  }

  const revenue = num(s.revenue);
  const productRevenue = num(s.product_revenue);
  const a = audienceRows[0] ?? {};

  return {
    data,
    meta: { page: safePage, pageSize, total, totalPages, allTotal: num(a.all_total) },
    counts,
    summary: {
      total,
      completed: num(s.completed),
      pending: num(s.pending),
      failedPayment: num(s.failed_payment),
      failedAmount: num(s.failed_amount),
      awaitingPayment: num(s.awaiting_payment),
      outstanding: num(s.outstanding),
      revenue,
      productRevenue,
      formFeeRevenue: revenue - productRevenue,
      withProducts: num(s.with_products),
      pendingDispatch: num(s.pending_dispatch),
      dispatched: num(s.dispatched),
      delivered: num(s.delivered),
      checkedIn: num(s.checked_in),
    },
    smsAudience: {
      pass: { all: num(a.pass_all), unsent: num(a.pass_unsent) },
      distance: { all: num(a.distance_all), unsent: num(a.distance_unsent) },
    },
  };
}
