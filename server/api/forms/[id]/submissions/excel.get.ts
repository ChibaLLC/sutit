import { getFormById } from "~~/server/services/form.service";
import { getFormGroups } from "~~/server/services/group.service";
import {
  getFilteredSubmissionIds,
  MAX_EXPORT_ROWS,
} from "~~/server/services/submissions-query.service";
import { getSubmissionsWithRelations } from "~~/server/services/submissions.service";
import { exportToExcel } from "~~/server/utils/excel";
import { requireFormOwner } from "~~/server/utils/form-owner";
import { readSubmissionQuery } from "~~/server/utils/submission-query-params";

export default defineEventHandler(async (event) => {
  try {
    const { form: ownedForm } = await requireFormOwner(event, getRouterParam(event, "id"));
    const formId = ownedForm.id;

    // Same filters and order as the submissions page. scope=page exports exactly the rows on
    // the current page; scope=all exports every matching row (capped).
    const { query, filters, window, page, pageSize } = readSubmissionQuery(event);
    const ids =
      query.scope === "page"
        ? await getFilteredSubmissionIds(formId, filters, window, pageSize, (page - 1) * pageSize)
        : await getFilteredSubmissionIds(formId, filters, window, MAX_EXPORT_ROWS);
    const submissions = await getSubmissionsWithRelations(formId, ids);

    const groups = await getFormGroups(formId);

    const buffer = await exportToExcel(submissions, groups?.groups || []);
    const form = await getFormById(formId);

    setHeader(
      event,
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    const suffix = query.scope === "page" ? `-page-${page}` : "";
    setHeader(
      event,
      "Content-Disposition",
      `attachment; filename=${form.slug}-submissions${suffix}.xlsx`,
    );
    setHeader(event, "X-Total-Rows", String(submissions.length));

    return buffer;
  } catch (e: any) {
    throw createError({
      statusCode: e.statusCode || 500,
      message: e.message || "An error occurred",
    });
  }
});
