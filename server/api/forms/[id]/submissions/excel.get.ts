import { getFormById } from "~~/server/services/form.service";
import { getFormGroups } from "~~/server/services/group.service";
import { getFormSubmissions } from "~~/server/services/submissions.service";
import { exportToExcel } from "~~/server/utils/excel";
import { requireFormOwner } from "~~/server/utils/form-owner";
import {
  filterSubmissions,
  filtersFromQuery,
  sortSubmissions,
} from "~~/shared/utils/submission-filters";

export default defineEventHandler(async (event) => {
  try {
    const { form: ownedForm } = await requireFormOwner(event, getRouterParam(event, "id"));
    const formId = ownedForm.id;

    // Same filters and order as the submissions page (shared/utils/submission-filters).
    // The browser sends the resolved date window as `from`/`to` so "today" means its local day.
    const query = getQuery(event);
    const filters = filtersFromQuery(query);
    const asDate = (v: unknown) => {
      const d = typeof v === "string" && v ? new Date(v) : null;
      return d && !Number.isNaN(d.getTime()) ? d : undefined;
    };
    const submissions = sortSubmissions(
      filterSubmissions(await getFormSubmissions(formId), filters, {
        from: asDate(query.from),
        to: asDate(query.to),
      }),
      filters.sort,
    );

    const groups = await getFormGroups(formId);

    const buffer = await exportToExcel(submissions, groups?.groups || []);
    const form = await getFormById(formId);

    setHeader(
      event,
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    setHeader(event, "Content-Disposition", `attachment; filename=${form.slug}.xlsx`);

    return buffer;
  } catch (e: any) {
    throw createError({
      statusCode: e.statusCode || 500,
      message: e.message || "An error occurred",
    });
  }
});
