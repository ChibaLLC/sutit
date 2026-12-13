import { auth } from "~~/server/lib/auth";
import {
  getUserDashboardStats,
  isDashboardRange,
  type DashboardRange,
} from "~~/server/services/dashboard.service";

/** GET /api/dashboard?range=7d|30d|90d|12m — the owner's KPIs, trends and insights. */
export default defineEventHandler(async (event) => {
  const session = await auth.api.getSession({ headers: event.headers });
  if (!session) {
    throw createError({ statusCode: 401, message: "Unauthorized" });
  }
  const { range } = getQuery(event);
  const selected: DashboardRange = isDashboardRange(range) ? range : "30d";
  return await getUserDashboardStats(session.user.id, selected);
});
