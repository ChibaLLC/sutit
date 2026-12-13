import { auth } from "~~/server/lib/auth";
import { getDashboardActivity } from "~~/server/services/dashboard.service";

/** GET /api/dashboard/activity?limit=15 — recent responses, payments and form changes. */
export default defineEventHandler(async (event) => {
  const session = await auth.api.getSession({ headers: event.headers });
  if (!session) {
    throw createError({ statusCode: 401, message: "Unauthorized" });
  }
  const limit = Math.min(50, Math.max(1, Number(getQuery(event).limit) || 15));
  return { data: await getDashboardActivity(session.user.id, limit) };
});
