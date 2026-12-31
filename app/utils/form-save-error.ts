/** Text for the toast shown when creating or updating a form fails. */
export const formSaveErrorMessage = (err: any): string => {
  const status = err?.statusCode ?? err?.status;
  if (!status) {
    return "We couldn't reach the server. Check your internet connection and try again.";
  }
  // Without a JSON message, err.message is a raw '[PUT] "/api/…": 502' string.
  return err?.data?.message || "Something went wrong on our side. Please try again.";
};
