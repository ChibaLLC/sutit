import { auth } from "~~/server/lib/auth";
import { getSubmissionById } from "~~/server/services/submissions.service";

export default defineEventHandler(async (event) => {
  const { id: formId, submissionId } = getRouterParams(event);

  if (!submissionId) {
    throw createError({ statusCode: 400, statusMessage: "Invalid submission ID" });
  }

  const session = await auth.api.getSession({ headers: event.headers });
  if (!session) {
    throw createError({ statusCode: 401, statusMessage: "Unauthorized" });
  }

  const submission = await getSubmissionById(submissionId);

  // Same 404 for "missing", "wrong form" and "not yours" so IDs cannot be probed.
  const userId = session.user.id;
  const canView =
    submission &&
    (!formId || submission.formId === formId || submission.form?.slug === formId) &&
    (submission.form?.createdBy === userId || submission.submitterId === userId);
  if (!canView) {
    throw createError({ statusCode: 404, statusMessage: "Submission not found" });
  }

  return { data: submission };
});
