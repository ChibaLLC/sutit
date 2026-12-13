import type { H3Event } from "h3";
import {
  DEFAULT_PAGE_SIZE,
  PAGE_SIZES,
  type DateWindow,
} from "~~/server/services/submissions-query.service";
import { filtersFromQuery } from "~~/shared/utils/submission-filters";

/**
 * Reads filters, the resolved date window (`from`/`to`, sent by the browser so "today" means
 * the user's local day) and pagination from the query string.
 */
export const readSubmissionQuery = (event: H3Event) => {
  const query = getQuery(event);
  const asDate = (v: unknown) => {
    const d = typeof v === "string" && v ? new Date(v) : null;
    return d && !Number.isNaN(d.getTime()) ? d : undefined;
  };
  const window: DateWindow = { from: asDate(query.from), to: asDate(query.to) };
  const page = Math.max(1, Math.floor(Number(query.page) || 1));
  const requested = Number(query.pageSize);
  const pageSize = (PAGE_SIZES as readonly number[]).includes(requested)
    ? requested
    : DEFAULT_PAGE_SIZE;
  return { query, filters: filtersFromQuery(query), window, page, pageSize };
};
