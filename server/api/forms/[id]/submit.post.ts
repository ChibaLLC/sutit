import { auth } from "~~/server/lib/auth";
import { getFormById } from "~~/server/services/form.service";
import { retryFormPayment } from "~~/server/services/payment.service";
import { submitForm, checkExistingSubmission } from "~~/server/services/submissions.service";
import { validateFormAnswers } from "~~/shared/utils/form-validation";

export default defineEventHandler(async (event) => {
  const formId = getRouterParam(event, "id");
  const query = getQuery(event);
  const token = query.token as string | undefined;

  if (!formId) {
    throw createError({ statusCode: 400, message: "Form ID is required" });
  }

  const form = await getFormById(formId, token);
  if (!form) {
    throw createError({ statusCode: 404, message: "Form not found" });
  }

  const session = await auth.api.getSession({ headers: event.headers });

  if (form.requiresLogin && !session?.user) {
    throw createError({
      statusCode: 401,
      message: "You must be logged in to submit this form",
    });
  }

  if (form.acceptResponses === false) {
    throw createError({
      statusCode: 400,
      message: "This form is not accepting responses right now",
    });
  }

  if (!form.allowMultipleSubmissions && session?.user) {
    const existing = await checkExistingSubmission(form.id, session.user.id);
    if (existing && existing.status === "completed") {
      throw createError({
        statusCode: 400,
        message: "You have already submitted this form",
      });
    }

    if (existing && (existing.status === "pending" || existing.status === "abandoned")) {
      const body = await readBody(event);
      try {
        const retryResult = await retryFormPayment(form, existing);

        return {
          data: {
            payment: retryResult.payment,
            ...existing,
            submissionId: existing.id,
          },
          message: "Payment retry initiated. Please complete on your phone.",
        };
      } catch (e: any) {
        throw createError({
          statusCode: 500,
          message: e.message || "Failed to retry payment. Please try again.",
        });
      }
    }
  }

  const body = await readBody(event);

  // The browser checks this too, but the API must not trust it.
  const fieldErrors = validateFormAnswers(form.pages as any, body?.formData ?? {});
  if (fieldErrors.length) {
    throw createError({
      statusCode: 400,
      message:
        fieldErrors.length === 1
          ? `${fieldErrors[0]!.label}: ${fieldErrors[0]!.message}`
          : `Please complete all required fields (${fieldErrors.length} missing or invalid)`,
      data: { fieldErrors },
    });
  }

  if (
    form.requireMerch &&
    (!body.selectedProducts || Object.keys(body.selectedProducts).length === 0)
  ) {
    throw createError({
      statusCode: 400,
      message: "This form requires you to select at least one product",
    });
  }

  try {
    const submission = await submitForm(formId, body, session?.user?.id, undefined, token);

    return {
      data: {
        ...submission.submmission,
        ...submission.pay,
        submissionId: submission.submmission.id,
      },
      message: submission.message,
    };
  } catch (e: any) {
    console.error("Form submission error:", e);
    throw createError({
      statusCode: 500,
      message: e.message || "Something went wrong. Please try again.",
    });
  }
});
