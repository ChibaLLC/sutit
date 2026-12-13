import { querySubmissions } from "~~/server/services/submissions-query.service";
import { requireFormOwner } from "~~/server/utils/form-owner";
import { readSubmissionQuery } from "~~/server/utils/submission-query-params";

/**
 * GET /api/forms/:id/submissions?page=1&pageSize=25&payment=paid&search=...&sort=newest&from=&to=
 * Filtered, sorted, paginated responses plus tab counts and stat-card totals.
 */
export default defineEventHandler(async (event) => {
  // Only the form owner may list responses (they contain personal data and payments).
  const { form } = await requireFormOwner(event, getRouterParam(event, "id"));
  const { filters, window, page, pageSize } = readSubmissionQuery(event);
  const result = await querySubmissions(form.id, filters, window, page, pageSize);
  return { success: true, ...result };
});
