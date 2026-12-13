import { getFormSubmissions, summarizeSubmissions } from "~~/server/services/submissions.service";
import { requireFormOwner } from "~~/server/utils/form-owner";

export default defineEventHandler(async (event) => {
  // Only the form owner may list responses (they contain personal data and payments).
  const { form } = await requireFormOwner(event, getRouterParam(event, "id"));
  const submissions = await getFormSubmissions(form.id);
  return {
    data: submissions,
    summary: summarizeSubmissions(submissions),
    success: true,
  };
});
