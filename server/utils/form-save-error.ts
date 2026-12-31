/**
 * Turns anything thrown while saving a form into an error that is safe and useful to show.
 * Drizzle's own messages contain the full SQL query, so they must never reach the client.
 */
export const toFormSaveError = (e: any) => {
  // Already a deliberate createError(), written for the user.
  if (e?.statusCode) return e;

  const dbError = e?.cause ?? e;
  switch (dbError?.code) {
    case "22001":
      return createError({
        statusCode: 422,
        message: "Some text in your form is too long. Shorten your longest text and save again.",
      });
    case "22003":
      return createError({
        statusCode: 422,
        message: "A number in your form is too large. Check your prices, quantities and limits.",
      });
    case "23505":
      if (String(dbError.constraint).includes("slug")) {
        return createError({
          statusCode: 409,
          message: "Another form already uses this link. Choose a different one.",
        });
      }
  }

  return createError({
    statusCode: 500,
    message: "Something went wrong on our side and your form was not saved. Please try again.",
  });
};
