import { sql, type SQL } from "drizzle-orm";

import db from "../db";

/**
 * Dashboard analytics for a form owner.
 *
 * Rules that keep the numbers honest:
 * - Only the user's own, non-deleted forms and non-deleted submissions count.
 * - Revenue is money actually received: payments with status "completed", dated by paid_at.
 *   A payment can be linked to a form through form_payments, a group, or a group member
 *   payment; each payment is counted once.
 * - Trends compare the selected period with the period of the same length right before it.
 */

export const DASHBOARD_RANGES = {
  "7d": { days: 7, bucket: "day" },
  "30d": { days: 30, bucket: "day" },
  "90d": { days: 90, bucket: "week" },
  "12m": { days: 365, bucket: "month" },
} as const;

export type DashboardRange = keyof typeof DASHBOARD_RANGES;

export const isDashboardRange = (value: unknown): value is DashboardRange =>
  typeof value === "string" && value in DASHBOARD_RANGES;

const num = (value: unknown) => Number(value ?? 0) || 0;

const rows = async <T = Record<string, unknown>>(query: SQL) =>
  (await db.execute(query)).rows as T[];

/** Percentage change from previous to current; null when there is nothing to compare with. */
const change = (current: number, previous: number) =>
  previous > 0 ? Math.round(((current - previous) / previous) * 1000) / 10 : null;

const rate = (part: number, whole: number) =>
  whole > 0 ? Math.round((part / whole) * 1000) / 10 : null;

/** Every completed-or-not payment tied to one of the user's forms, once per payment. */
const ownedPayments = (userId: string) => sql`
  owned_forms AS (
    SELECT id, title FROM forms WHERE created_by = ${userId} AND deleted_at IS NULL
  ),
  linked AS (
    SELECT fp.payment_id, fp.form_id FROM form_payments fp
      JOIN owned_forms f ON f.id = fp.form_id
    UNION
    SELECT g.payment_id, g.form_id FROM form_groups g
      JOIN owned_forms f ON f.id = g.form_id
      WHERE g.payment_id IS NOT NULL
    UNION
    SELECT mp.payment_id, g.form_id FROM form_group_member_payments mp
      JOIN form_groups g ON g.id = mp.group_id
      JOIN owned_forms f ON f.id = g.form_id
  ),
  owned_payments AS (
    SELECT DISTINCT ON (p.id)
      p.id, p.amount, p.status, p.phone_number, p.receipt_number,
      COALESCE(p.paid_at, p.updated_at) AS paid_at, p.created_at, l.form_id
    FROM payments p JOIN linked l ON l.payment_id = p.id
    ORDER BY p.id
  )`;

export async function getUserDashboardStats(userId: string, range: DashboardRange = "30d") {
  const { days, bucket } = DASHBOARD_RANGES[range];
  const now = new Date();
  const start = new Date(now.getTime() - days * 86_400_000);
  const prevStart = new Date(start.getTime() - days * 86_400_000);
  const startIso = start.toISOString();
  const prevStartIso = prevStart.toISOString();
  const soonIso = new Date(now.getTime() + 7 * 86_400_000).toISOString();

  const [
    formRows,
    responseRows,
    revenueRows,
    seriesRows,
    topFormRows,
    statusRows,
    payoutRows,
    attentionRows,
    recentPaymentRows,
    participantRows,
  ] = await Promise.all([
    // Forms
    rows(sql`
      SELECT
        COUNT(*) AS total,
        COUNT(*) FILTER (WHERE status = 'published') AS published,
        COUNT(*) FILTER (WHERE status = 'draft') AS drafts,
        COUNT(*) FILTER (
          WHERE status = 'published' AND COALESCE(accept_responses, true)
            AND (expires_at IS NULL OR expires_at > now())
        ) AS live,
        COUNT(*) FILTER (WHERE created_at >= ${startIso}) AS created_in_period
      FROM forms WHERE created_by = ${userId} AND deleted_at IS NULL`),

    // Responses (current vs previous period, plus all-time)
    rows(sql`
      SELECT
        COUNT(*) AS all_time,
        COUNT(*) FILTER (WHERE s.submitted_at >= ${startIso}) AS current,
        COUNT(*) FILTER (WHERE s.submitted_at >= ${prevStartIso} AND s.submitted_at < ${startIso}) AS previous,
        COUNT(*) FILTER (WHERE s.submitted_at >= ${startIso} AND s.status = 'completed') AS completed,
        COUNT(*) FILTER (WHERE s.submitted_at >= ${prevStartIso} AND s.submitted_at < ${startIso} AND s.status = 'completed') AS prev_completed,
        COUNT(*) FILTER (WHERE s.submitted_at >= ${startIso} AND COALESCE(s.price_paid, 0) > 0) AS paid_attempts,
        COUNT(*) FILTER (WHERE s.submitted_at >= ${startIso} AND COALESCE(s.price_paid, 0) > 0 AND s.status = 'completed') AS paid_completed,
        COUNT(*) FILTER (WHERE s.submitted_at >= ${prevStartIso} AND s.submitted_at < ${startIso} AND COALESCE(s.price_paid, 0) > 0) AS prev_paid_attempts,
        COUNT(*) FILTER (WHERE s.submitted_at >= ${prevStartIso} AND s.submitted_at < ${startIso} AND COALESCE(s.price_paid, 0) > 0 AND s.status = 'completed') AS prev_paid_completed,
        COUNT(DISTINCT COALESCE(s.submitter_id, s.metadata->'tokenData'->>'phoneNumber', s.id::text))
          FILTER (WHERE s.submitted_at >= ${startIso}) AS unique_people
      FROM form_submissions s
      JOIN forms f ON f.id = s.form_id
      WHERE f.created_by = ${userId} AND f.deleted_at IS NULL AND s.deleted_at IS NULL`),

    // Revenue actually received
    rows(sql`
      WITH ${ownedPayments(userId)}
      SELECT
        COALESCE(SUM(amount) FILTER (WHERE status = 'completed'), 0) AS all_time,
        COALESCE(SUM(amount) FILTER (WHERE status = 'completed' AND paid_at >= ${startIso}), 0) AS current,
        COALESCE(SUM(amount) FILTER (WHERE status = 'completed' AND paid_at >= ${prevStartIso} AND paid_at < ${startIso}), 0) AS previous,
        COUNT(*) FILTER (WHERE status = 'completed' AND paid_at >= ${startIso}) AS paid_count,
        COUNT(*) FILTER (WHERE status = 'completed' AND paid_at >= ${prevStartIso} AND paid_at < ${startIso}) AS prev_paid_count,
        COUNT(*) FILTER (WHERE status = 'failed' AND created_at >= ${startIso}) AS failed_count,
        COALESCE(SUM(amount) FILTER (WHERE status = 'pending' AND created_at >= ${startIso}), 0) AS pending_amount
      FROM owned_payments`),

    // Time series: responses and revenue per bucket
    rows(sql`
      WITH ${ownedPayments(userId)},
      buckets AS (
        SELECT generate_series(
          date_trunc(${bucket}, ${startIso}::timestamp),
          date_trunc(${bucket}, now()::timestamp),
          ('1 ' || ${bucket})::interval
        ) AS bucket
      ),
      resp AS (
        SELECT date_trunc(${bucket}, s.submitted_at) AS bucket, COUNT(*) AS responses
        FROM form_submissions s JOIN owned_forms f ON f.id = s.form_id
        WHERE s.deleted_at IS NULL AND s.submitted_at >= ${startIso}
        GROUP BY 1
      ),
      rev AS (
        SELECT date_trunc(${bucket}, paid_at) AS bucket, SUM(amount) AS revenue
        FROM owned_payments WHERE status = 'completed' AND paid_at >= ${startIso}
        GROUP BY 1
      )
      SELECT b.bucket, COALESCE(r.responses, 0) AS responses, COALESCE(v.revenue, 0) AS revenue
      FROM buckets b
      LEFT JOIN resp r ON r.bucket = b.bucket
      LEFT JOIN rev v ON v.bucket = b.bucket
      ORDER BY b.bucket`),

    // Top forms in the period
    rows(sql`
      WITH ${ownedPayments(userId)},
      resp AS (
        SELECT s.form_id,
          COUNT(*) AS responses,
          COUNT(*) FILTER (WHERE s.status = 'completed') AS completed
        FROM form_submissions s JOIN owned_forms f ON f.id = s.form_id
        WHERE s.deleted_at IS NULL AND s.submitted_at >= ${startIso}
        GROUP BY s.form_id
      ),
      rev AS (
        SELECT form_id, SUM(amount) AS revenue
        FROM owned_payments WHERE status = 'completed' AND paid_at >= ${startIso}
        GROUP BY form_id
      )
      SELECT f.id, f.title, f.slug, f.status, f.price,
        COALESCE(r.responses, 0) AS responses,
        COALESCE(r.completed, 0) AS completed,
        COALESCE(v.revenue, 0) AS revenue
      FROM forms f
      LEFT JOIN resp r ON r.form_id = f.id
      LEFT JOIN rev v ON v.form_id = f.id
      WHERE f.created_by = ${userId} AND f.deleted_at IS NULL
        AND (COALESCE(r.responses, 0) > 0 OR COALESCE(v.revenue, 0) > 0)
      ORDER BY revenue DESC, responses DESC
      LIMIT 6`),

    // Response status mix in the period
    rows(sql`
      SELECT COALESCE(s.status::text, 'pending') AS status, COUNT(*) AS count
      FROM form_submissions s JOIN forms f ON f.id = s.form_id
      WHERE f.created_by = ${userId} AND f.deleted_at IS NULL
        AND s.deleted_at IS NULL AND s.submitted_at >= ${startIso}
      GROUP BY 1`),

    // Payouts to the owner
    rows(sql`
      SELECT
        COALESCE(SUM(d.amount) FILTER (WHERE d.status = 'completed'), 0) AS paid_out,
        COALESCE(SUM(d.amount) FILTER (WHERE d.status IN ('pending', 'processing')), 0) AS in_transit,
        COUNT(*) FILTER (WHERE d.status = 'failed') AS failed_count,
        COALESCE(SUM(d.amount) FILTER (WHERE d.status = 'failed'), 0) AS failed_amount
      FROM disbursements d JOIN forms f ON f.id = d.form_id
      WHERE f.created_by = ${userId} AND f.deleted_at IS NULL`),

    // Things that need the owner's attention
    rows(sql`
      SELECT
        (SELECT COUNT(*) FROM form_submissions s JOIN forms f ON f.id = s.form_id
          WHERE f.created_by = ${userId} AND f.deleted_at IS NULL AND s.deleted_at IS NULL
            AND s.status = 'completed'
            AND EXISTS (SELECT 1 FROM store_responses sr WHERE sr.submission_id = s.id)
            AND NOT EXISTS (SELECT 1 FROM dispatches d WHERE d.submission_id = s.id)
        ) AS pending_dispatch,
        (SELECT COUNT(*) FROM form_submissions s JOIN forms f ON f.id = s.form_id
          WHERE f.created_by = ${userId} AND f.deleted_at IS NULL AND s.deleted_at IS NULL
            AND s.status::text = 'failed_payment' AND s.submitted_at >= ${startIso}
        ) AS failed_payments,
        (SELECT COUNT(*) FROM forms
          WHERE created_by = ${userId} AND deleted_at IS NULL AND status = 'published'
            AND expires_at > now() AND expires_at <= ${soonIso}
        ) AS expiring_soon,
        (SELECT COUNT(*) FROM forms
          WHERE created_by = ${userId} AND deleted_at IS NULL AND status = 'published'
            AND (COALESCE(price, 0) > 0 OR require_merch) AND payout_method IS NULL
        ) AS missing_payout`),

    // Latest money in
    rows(sql`
      WITH ${ownedPayments(userId)}
      SELECT op.id, op.amount, op.receipt_number, op.phone_number, op.paid_at, f.id AS form_id, f.title
      FROM owned_payments op JOIN owned_forms f ON f.id = op.form_id
      WHERE op.status = 'completed'
      ORDER BY op.paid_at DESC
      LIMIT 6`),

    // The user as a participant
    rows(sql`
      SELECT
        (SELECT COUNT(*) FROM form_submissions WHERE submitter_id = ${userId} AND deleted_at IS NULL) AS submissions_made,
        (SELECT COUNT(*) FROM form_groups WHERE leader_id = ${userId}) AS groups_created,
        (SELECT COUNT(*) FROM form_group_members WHERE user_id = ${userId}) AS groups_joined`),
  ]);

  const f = formRows[0] ?? {};
  const r = responseRows[0] ?? {};
  const v = revenueRows[0] ?? {};
  const p = payoutRows[0] ?? {};
  const a = attentionRows[0] ?? {};
  const me = participantRows[0] ?? {};

  const revenue = num(v.current);
  const prevRevenue = num(v.previous);
  const paidCount = num(v.paid_count);
  const prevPaidCount = num(v.prev_paid_count);
  const responses = num(r.current);
  const prevResponses = num(r.previous);
  const conversion = rate(num(r.paid_completed), num(r.paid_attempts));
  const prevConversion = rate(num(r.prev_paid_completed), num(r.prev_paid_attempts));
  const avgOrder = paidCount ? Math.round(revenue / paidCount) : 0;
  const prevAvgOrder = prevPaidCount ? Math.round(prevRevenue / prevPaidCount) : 0;

  const series = seriesRows.map((row: any) => ({
    date: new Date(row.bucket).toISOString(),
    responses: num(row.responses),
    revenue: num(row.revenue),
  }));
  const busiest = series.reduce<(typeof series)[number] | null>(
    (best, point) => (!best || point.responses > best.responses ? point : best),
    null,
  );

  return {
    range,
    bucket,
    period: { start: startIso, end: now.toISOString(), previousStart: prevStartIso },
    kpis: {
      revenue: { value: revenue, previous: prevRevenue, change: change(revenue, prevRevenue) },
      responses: {
        value: responses,
        previous: prevResponses,
        change: change(responses, prevResponses),
      },
      // Share of paid submissions where the M-Pesa payment went through.
      paymentSuccessRate: {
        value: conversion,
        previous: prevConversion,
        change:
          conversion != null && prevConversion != null
            ? Math.round((conversion - prevConversion) * 10) / 10
            : null,
      },
      averageOrder: {
        value: avgOrder,
        previous: prevAvgOrder,
        change: change(avgOrder, prevAvgOrder),
      },
    },
    totals: {
      revenueAllTime: num(v.all_time),
      responsesAllTime: num(r.all_time),
      paidCount,
      failedPayments: num(v.failed_count),
      pendingAmount: num(v.pending_amount),
      completedResponses: num(r.completed),
      completionRate: rate(num(r.completed), responses),
      uniquePeople: num(r.unique_people),
    },
    forms: {
      total: num(f.total),
      published: num(f.published),
      live: num(f.live),
      drafts: num(f.drafts),
      createdInPeriod: num(f.created_in_period),
    },
    payouts: {
      paidOut: num(p.paid_out),
      inTransit: num(p.in_transit),
      failedCount: num(p.failed_count),
      failedAmount: num(p.failed_amount),
    },
    attention: {
      pendingDispatch: num(a.pending_dispatch),
      failedPayments: num(a.failed_payments),
      expiringSoon: num(a.expiring_soon),
      missingPayout: num(a.missing_payout),
      failedPayouts: num(p.failed_count),
    },
    series,
    busiest: busiest && busiest.responses > 0 ? busiest : null,
    statusBreakdown: statusRows.map((row: any) => ({
      status: String(row.status),
      count: num(row.count),
    })),
    topForms: topFormRows.map((row: any) => ({
      id: row.id,
      title: row.title,
      slug: row.slug,
      status: row.status,
      price: num(row.price),
      responses: num(row.responses),
      completed: num(row.completed),
      revenue: num(row.revenue),
      completionRate: rate(num(row.completed), num(row.responses)),
    })),
    recentPayments: recentPaymentRows.map((row: any) => ({
      id: row.id,
      amount: num(row.amount),
      receipt: row.receipt_number,
      // Only the last 3 digits: enough to recognise, not enough to misuse.
      phone: row.phone_number ? `•••${String(row.phone_number).slice(-3)}` : null,
      paidAt: row.paid_at ? new Date(row.paid_at).toISOString() : null,
      formId: row.form_id,
      formTitle: row.title,
    })),
    participant: {
      submissionsMade: num(me.submissions_made),
      groupsCreated: num(me.groups_created),
      groupsJoined: num(me.groups_joined),
    },
  };
}

export type DashboardStats = Awaited<ReturnType<typeof getUserDashboardStats>>;

/**
 * A live feed of what happened on the user's forms: new responses, payments in,
 * failed payments, and form changes from the activity log.
 */
export async function getDashboardActivity(userId: string, limit = 15) {
  const result = await rows<any>(sql`
    WITH ${ownedPayments(userId)},
    events AS (
      SELECT 'response' AS kind, s.id::text AS id, s.submitted_at AS at, f.id AS form_id, f.title AS form_title,
        u.name AS actor, NULL::int AS amount
      FROM form_submissions s
      JOIN owned_forms f ON f.id = s.form_id
      LEFT JOIN "user" u ON u.id = s.submitter_id
      WHERE s.deleted_at IS NULL
      UNION ALL
      SELECT CASE WHEN op.status = 'completed' THEN 'payment' ELSE 'payment_failed' END,
        op.id::text, CASE WHEN op.status = 'completed' THEN op.paid_at ELSE op.created_at END,
        f.id, f.title, NULL, op.amount
      FROM owned_payments op JOIN owned_forms f ON f.id = op.form_id
      WHERE op.status IN ('completed', 'failed')
      UNION ALL
      SELECT a.type::text, a.id::text, a.created_at, a.form_id, COALESCE(fm.title, a.description), NULL, NULL
      FROM activities a LEFT JOIN forms fm ON fm.id = a.form_id
      WHERE a.user_id = ${userId}
    )
    SELECT * FROM events WHERE at IS NOT NULL ORDER BY at DESC LIMIT ${limit}`);

  return result.map((row) => ({
    kind: String(row.kind),
    id: `${row.kind}:${row.id}`,
    at: new Date(row.at).toISOString(),
    formId: row.form_id,
    formTitle: row.form_title,
    actor: row.actor ?? null,
    amount: row.amount == null ? null : num(row.amount),
  }));
}
