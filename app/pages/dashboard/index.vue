<script setup lang="ts">
  import {
    AlertTriangle,
    ArrowDownRight,
    ArrowRight,
    ArrowUpRight,
    Banknote,
    CheckCircle2,
    Clock,
    CreditCard,
    FileText,
    Inbox,
    Layers,
    Lightbulb,
    Minus,
    Package,
    Plus,
    Receipt,
    RefreshCw,
    Send,
    Settings,
    TrendingUp,
    Users,
    Wallet,
    XCircle,
  } from "lucide-vue-next";
  import { computed, ref } from "vue";

  import { useAuthStore } from "~/stores/auth";

  definePageMeta({ middleware: ["auth"] });
  useHead({ title: "Dashboard" });

  const authStore = useAuthStore();

  type Range = "7d" | "30d" | "90d" | "12m";
  const ranges: { value: Range; label: string; long: string }[] = [
    { value: "7d", label: "7D", long: "last 7 days" },
    { value: "30d", label: "30D", long: "last 30 days" },
    { value: "90d", label: "90D", long: "last 90 days" },
    { value: "12m", label: "12M", long: "last 12 months" },
  ];
  const range = ref<Range>("30d");
  const rangeLong = computed(() => ranges.find((r) => r.value === range.value)!.long);

  const {
    data: stats,
    pending: statsPending,
    error: statsError,
    refresh: refreshStats,
  } = useFetch("/api/dashboard", { query: { range }, watch: [range] });
  const {
    data: activity,
    pending: activityPending,
    refresh: refreshActivity,
  } = useFetch("/api/dashboard/activity", { query: { limit: 12 } });

  const refreshing = ref(false);
  const refreshAll = async () => {
    refreshing.value = true;
    await Promise.all([refreshStats(), refreshActivity()]);
    refreshing.value = false;
  };

  // ---------- formatting ----------
  const kes = (n: number) => `KES ${Math.round(n || 0).toLocaleString()}`;
  const compactKes = (n: number) =>
    n >= 1_000_000
      ? `KES ${(n / 1_000_000).toFixed(1)}M`
      : n >= 10_000
        ? `KES ${(n / 1000).toFixed(1)}K`
        : kes(n);
  const count = (n: number) => Math.round(n || 0).toLocaleString();
  const pct = (n: number | null | undefined) => (n == null ? "—" : `${n}%`);

  const timeAgo = (iso: string) => {
    const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
    if (s < 60) return "just now";
    if (s < 3600) return `${Math.floor(s / 60)}m ago`;
    if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
    if (s < 7 * 86400) return `${Math.floor(s / 86400)}d ago`;
    return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  };

  const greeting = computed(() => {
    const h = new Date().getHours();
    return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
  });
  const firstName = computed(() => authStore.user?.name?.split(" ")[0] ?? "");

  // ---------- KPIs ----------
  type Kpi = {
    key: string;
    label: string;
    value: string;
    change: number | null;
    unit: "%" | "pp";
    previous: string;
    icon: any;
    hint: string;
  };
  const kpis = computed<Kpi[]>(() => {
    const k = stats.value?.kpis;
    if (!k) return [];
    return [
      {
        key: "revenue",
        label: "Revenue",
        value: kes(k.revenue.value),
        change: k.revenue.change,
        unit: "%",
        previous: kes(k.revenue.previous),
        icon: Wallet,
        hint: "Completed M-Pesa payments",
      },
      {
        key: "responses",
        label: "Responses",
        value: count(k.responses.value),
        change: k.responses.change,
        unit: "%",
        previous: count(k.responses.previous),
        icon: Inbox,
        hint: `${count(stats.value!.totals.uniquePeople)} unique people`,
      },
      {
        key: "success",
        label: "Payment success",
        value: pct(k.paymentSuccessRate.value),
        change: k.paymentSuccessRate.change,
        unit: "pp",
        previous: pct(k.paymentSuccessRate.previous),
        icon: CheckCircle2,
        hint: "Paid submissions that completed payment",
      },
      {
        key: "aov",
        label: "Average payment",
        value: kes(k.averageOrder.value),
        change: k.averageOrder.change,
        unit: "%",
        previous: kes(k.averageOrder.previous),
        icon: Receipt,
        hint: `${count(stats.value!.totals.paidCount)} payments received`,
      },
    ];
  });

  // ---------- chart ----------
  const metric = ref<"revenue" | "responses">("revenue");
  const chartPoints = computed(() =>
    (stats.value?.series ?? []).map((p) => ({ date: p.date, value: p[metric.value] })),
  );
  const chartTotal = computed(() => chartPoints.value.reduce((s, p) => s + p.value, 0));
  const chartFormat = (v: number) =>
    metric.value === "revenue" ? kes(v) : `${count(v)} responses`;

  // ---------- attention ----------
  const attention = computed(() => {
    const a = stats.value?.attention;
    if (!a) return [];
    return [
      a.failedPayouts && {
        icon: XCircle,
        tone: "critical",
        text: `${a.failedPayouts} payout${a.failedPayouts === 1 ? "" : "s"} failed (${kes(stats.value!.payouts.failedAmount)})`,
        action: "Review",
        to: "/forms",
      },
      a.missingPayout && {
        icon: Banknote,
        tone: "warning",
        text: `${a.missingPayout} paid form${a.missingPayout === 1 ? " has" : "s have"} no payout destination`,
        action: "Set up",
        to: "/forms",
      },
      a.pendingDispatch && {
        icon: Package,
        tone: "warning",
        text: `${a.pendingDispatch} paid order${a.pendingDispatch === 1 ? "" : "s"} waiting to be dispatched`,
        action: "Dispatch",
        to: "/forms",
      },
      a.failedPayments && {
        icon: CreditCard,
        tone: "warning",
        text: `${a.failedPayments} payment${a.failedPayments === 1 ? "" : "s"} failed in the ${rangeLong.value}`,
        action: "Follow up",
        to: "/forms",
      },
      a.expiringSoon && {
        icon: Clock,
        tone: "info",
        text: `${a.expiringSoon} form${a.expiringSoon === 1 ? " closes" : "s close"} within 7 days`,
        action: "View",
        to: "/forms",
      },
    ].filter(Boolean) as { icon: any; tone: string; text: string; action: string; to: string }[];
  });

  const toneClass: Record<string, string> = {
    critical:
      "border-red-200 bg-red-50 text-red-900 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-200",
    warning:
      "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200",
    info: "border-blue-200 bg-blue-50 text-blue-900 dark:border-blue-900/50 dark:bg-blue-950/40 dark:text-blue-200",
  };

  // ---------- insights (plain-language, derived from real numbers) ----------
  const insights = computed(() => {
    const s = stats.value;
    if (!s) return [];
    const out: string[] = [];
    const rc = s.kpis.revenue.change;
    if (rc != null && Math.abs(rc) >= 5) {
      out.push(
        `Revenue is ${rc > 0 ? "up" : "down"} ${Math.abs(rc)}% on the previous ${rangeLong.value.replace("last ", "")} (${kes(s.kpis.revenue.previous)} → ${kes(s.kpis.revenue.value)}).`,
      );
    } else if (rc == null && s.kpis.revenue.value > 0) {
      out.push(`You received ${kes(s.kpis.revenue.value)}, with no payments in the period before.`);
    }
    const top = s.topForms[0];
    if (top && s.kpis.revenue.value > 0 && top.revenue > 0) {
      const share = Math.round((top.revenue / s.kpis.revenue.value) * 100);
      out.push(`“${top.title}” brought in ${share}% of revenue (${kes(top.revenue)}).`);
    } else if (top && top.responses > 0) {
      out.push(`“${top.title}” is your busiest form with ${count(top.responses)} responses.`);
    }
    if (s.busiest) {
      const d = new Date(s.busiest.date).toLocaleDateString(undefined, {
        weekday: s.bucket === "day" ? "long" : undefined,
        day: "numeric",
        month: s.bucket === "month" ? "long" : "short",
      });
      out.push(`Busiest ${s.bucket}: ${d}, with ${count(s.busiest.responses)} responses.`);
    }
    const sr = s.kpis.paymentSuccessRate.value;
    if (sr != null && sr < 70 && s.totals.failedPayments > 0) {
      out.push(
        `Only ${sr}% of paid submissions completed payment. ${s.totals.failedPayments} M-Pesa prompts failed or were cancelled — a reminder SMS could recover some.`,
      );
    }
    if (s.totals.pendingAmount > 0) {
      out.push(`${kes(s.totals.pendingAmount)} is still waiting on M-Pesa confirmation.`);
    }
    if (!out.length && s.kpis.responses.value === 0) {
      out.push(`No responses in the ${rangeLong.value}. Share a live form to get started.`);
    }
    return out.slice(0, 4);
  });

  // ---------- status mix ----------
  const statusMeta: Record<string, { label: string; class: string; icon: any }> = {
    completed: { label: "Completed", class: "bg-emerald-500", icon: CheckCircle2 },
    pending: { label: "Awaiting payment", class: "bg-amber-400", icon: Clock },
    processing: { label: "Processing", class: "bg-blue-500", icon: RefreshCw },
    failed_payment: { label: "Payment failed", class: "bg-red-500", icon: XCircle },
    partial: { label: "Partial", class: "bg-slate-400", icon: Minus },
    abandoned: { label: "Abandoned", class: "bg-slate-300", icon: Minus },
  };
  const statusTotal = computed(() =>
    (stats.value?.statusBreakdown ?? []).reduce((s, r) => s + r.count, 0),
  );
  const statusRows = computed(() =>
    [...(stats.value?.statusBreakdown ?? [])]
      .sort((a, b) => b.count - a.count)
      .map((r) => ({
        ...r,
        meta: statusMeta[r.status] ?? { label: r.status, class: "bg-slate-400", icon: Minus },
        share: statusTotal.value ? (r.count / statusTotal.value) * 100 : 0,
      })),
  );

  // ---------- activity ----------
  const activityMeta: Record<string, { icon: any; class: string; text: (a: any) => string }> = {
    response: {
      icon: Inbox,
      class: "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300",
      text: (a) => `${a.actor ?? "Someone"} responded to`,
    },
    payment: {
      icon: Wallet,
      class: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300",
      text: (a) => `${kes(a.amount)} received for`,
    },
    payment_failed: {
      icon: XCircle,
      class: "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300",
      text: (a) => `${kes(a.amount)} payment failed on`,
    },
    form_created: {
      icon: Plus,
      class: "bg-muted text-muted-foreground",
      text: () => "You created",
    },
    form_updated: {
      icon: FileText,
      class: "bg-muted text-muted-foreground",
      text: () => "You updated",
    },
    form_published: {
      icon: Send,
      class: "bg-muted text-muted-foreground",
      text: () => "You published",
    },
    form_deleted: {
      icon: XCircle,
      class: "bg-muted text-muted-foreground",
      text: () => "You deleted",
    },
  };
  const activityOf = (kind: string) =>
    activityMeta[kind] ?? {
      icon: FileText,
      class: "bg-muted text-muted-foreground",
      text: () => kind.replace(/_/g, " "),
    };

  const quickActions = [
    {
      name: "Create a form",
      description: "Start from scratch or a template",
      href: "/forms/new",
      icon: Plus,
    },
    {
      name: "Manage forms",
      description: "Edit, share and see responses",
      href: "/forms",
      icon: Settings,
    },
    { name: "Groups", description: "Groups you lead or joined", href: "/groups", icon: Layers },
  ];
</script>

<template>
  <main class="container mx-auto max-w-7xl space-y-6 px-4 py-8">
    <!-- Header -->
    <div class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p class="text-muted-foreground text-sm">
          {{ greeting }}{{ firstName ? `, ${firstName}` : "" }}
        </p>
        <h1 class="text-3xl font-bold tracking-tight">Dashboard</h1>
        <p class="text-muted-foreground mt-1 text-sm">
          How your forms performed in the {{ rangeLong }}, compared with the period before.
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <div class="bg-muted inline-flex rounded-lg p-1" role="group" aria-label="Date range">
          <button
            v-for="r in ranges"
            :key="r.value"
            type="button"
            class="rounded-md px-3 py-1.5 text-xs font-medium transition-colors"
            :class="
              range === r.value
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            "
            :aria-pressed="range === r.value"
            :title="r.long"
            @click="range = r.value"
          >
            {{ r.label }}
          </button>
        </div>
        <Button variant="outline" size="icon" aria-label="Refresh" @click="refreshAll">
          <RefreshCw class="h-4 w-4" :class="refreshing ? 'animate-spin' : ''" />
        </Button>
        <Button as-child>
          <NuxtLink to="/forms/new"><Plus class="mr-1 h-4 w-4" /> New form</NuxtLink>
        </Button>
      </div>
    </div>

    <!-- Error -->
    <div
      v-if="statsError"
      class="border-destructive/40 bg-destructive/5 text-destructive flex items-center justify-between gap-4 rounded-xl border p-4 text-sm"
      role="alert"
    >
      <span>We couldn't load your dashboard. {{ statsError.statusMessage || "" }}</span>
      <Button variant="outline" size="sm" @click="refreshAll">Try again</Button>
    </div>

    <!-- Needs attention -->
    <div v-if="attention.length" class="grid gap-2 md:grid-cols-2">
      <NuxtLink
        v-for="item in attention"
        :key="item.text"
        :to="item.to"
        class="group flex items-center gap-3 rounded-xl border px-4 py-3 text-sm transition-colors"
        :class="toneClass[item.tone]"
      >
        <component :is="item.icon" class="h-4 w-4 shrink-0" />
        <span class="flex-1">{{ item.text }}</span>
        <span class="flex items-center gap-1 text-xs font-semibold">
          {{ item.action }}
          <ArrowRight class="h-3 w-3 transition-transform group-hover:translate-x-0.5" />
        </span>
      </NuxtLink>
    </div>

    <!-- KPIs -->
    <div class="grid grid-cols-2 gap-4 lg:grid-cols-4">
      <template v-if="statsPending && !stats">
        <div v-for="i in 4" :key="i" class="bg-card rounded-xl border p-5">
          <div class="bg-muted h-4 w-24 animate-pulse rounded" />
          <div class="bg-muted mt-3 h-8 w-28 animate-pulse rounded" />
          <div class="bg-muted mt-3 h-3 w-32 animate-pulse rounded" />
        </div>
      </template>
      <div
        v-for="k in kpis"
        v-else
        :key="k.key"
        class="bg-card rounded-xl border p-5 transition-opacity"
        :class="statsPending ? 'opacity-60' : ''"
      >
        <div class="flex items-center justify-between">
          <p class="text-muted-foreground text-sm font-medium">{{ k.label }}</p>
          <component :is="k.icon" class="text-muted-foreground h-4 w-4" />
        </div>
        <p class="mt-2 text-2xl font-bold tracking-tight tabular-nums sm:text-3xl">{{ k.value }}</p>
        <div class="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <span
            v-if="k.change != null"
            class="inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-semibold"
            :class="
              k.change > 0
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                : k.change < 0
                  ? 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300'
                  : 'bg-muted text-muted-foreground'
            "
          >
            <ArrowUpRight v-if="k.change > 0" class="h-3 w-3" />
            <ArrowDownRight v-else-if="k.change < 0" class="h-3 w-3" />
            <Minus v-else class="h-3 w-3" />
            {{ k.change > 0 ? "+" : "" }}{{ k.change }}{{ k.unit === "pp" ? " pts" : "%" }}
          </span>
          <span v-else class="text-muted-foreground">No earlier data</span>
          <span class="text-muted-foreground">vs {{ k.previous }}</span>
        </div>
        <p class="text-muted-foreground mt-1 text-xs">{{ k.hint }}</p>
      </div>
    </div>

    <!-- Trend + insights -->
    <div class="grid gap-4 lg:grid-cols-3">
      <section class="bg-card rounded-xl border p-5 lg:col-span-2">
        <div class="mb-6 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 class="font-semibold">
              {{ metric === "revenue" ? "Revenue" : "Responses" }} over time
            </h2>
            <p class="text-2xl font-bold tabular-nums">
              {{ metric === "revenue" ? kes(chartTotal) : count(chartTotal) }}
              <span class="text-muted-foreground text-sm font-normal">in the {{ rangeLong }}</span>
            </p>
          </div>
          <div class="bg-muted inline-flex rounded-lg p-1" role="group" aria-label="Chart measure">
            <button
              v-for="m in ['revenue', 'responses'] as const"
              :key="m"
              type="button"
              class="rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors"
              :class="
                metric === m
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              "
              :aria-pressed="metric === m"
              @click="metric = m"
            >
              {{ m }}
            </button>
          </div>
        </div>
        <div v-if="statsPending && !stats" class="bg-muted h-56 animate-pulse rounded-lg" />
        <div
          v-else-if="chartTotal === 0"
          class="text-muted-foreground flex h-56 flex-col items-center justify-center gap-2 rounded-lg border border-dashed text-sm"
        >
          <TrendingUp class="h-8 w-8 opacity-40" />
          No {{ metric }} in the {{ rangeLong }} yet
        </div>
        <DashboardTrendChart
          v-else
          :points="chartPoints"
          :bucket="stats?.bucket ?? 'day'"
          :label="metric === 'revenue' ? 'Revenue (KES)' : 'Responses'"
          :format="chartFormat"
        />
      </section>

      <section class="bg-card flex flex-col rounded-xl border p-5">
        <h2 class="flex items-center gap-2 font-semibold">
          <Lightbulb class="h-4 w-4 text-amber-500" /> Insights
        </h2>
        <div v-if="statsPending && !stats" class="mt-4 space-y-3">
          <div v-for="i in 3" :key="i" class="bg-muted h-10 animate-pulse rounded" />
        </div>
        <ul v-else class="mt-4 space-y-3 text-sm">
          <li v-for="(text, i) in insights" :key="i" class="flex gap-2">
            <span class="bg-primary mt-2 h-1.5 w-1.5 shrink-0 rounded-full" />
            <span>{{ text }}</span>
          </li>
        </ul>

        <!-- Response status mix -->
        <div v-if="statusTotal" class="mt-auto pt-6">
          <p class="text-muted-foreground mb-2 text-xs font-medium tracking-wide uppercase">
            Response status
          </p>
          <div class="flex h-2.5 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
            <div
              v-for="s in statusRows"
              :key="s.status"
              :class="s.meta.class"
              :style="{ width: `${s.share}%` }"
            />
          </div>
          <ul class="mt-3 space-y-1.5 text-xs">
            <li v-for="s in statusRows" :key="s.status" class="flex items-center gap-2">
              <component :is="s.meta.icon" class="text-muted-foreground h-3.5 w-3.5" />
              <span class="h-2 w-2 rounded-full" :class="s.meta.class" />
              <span class="flex-1">{{ s.meta.label }}</span>
              <span class="font-medium tabular-nums">{{ count(s.count) }}</span>
              <span class="text-muted-foreground w-10 text-right tabular-nums"
                >{{ Math.round(s.share) }}%</span
              >
            </li>
          </ul>
        </div>
      </section>
    </div>

    <!-- Top forms + money -->
    <div class="grid gap-4 lg:grid-cols-3">
      <section class="bg-card overflow-hidden rounded-xl border lg:col-span-2">
        <div class="flex items-center justify-between border-b px-5 py-4">
          <div>
            <h2 class="font-semibold">Top forms</h2>
            <p class="text-muted-foreground text-xs">
              By revenue, then responses, in the {{ rangeLong }}
            </p>
          </div>
          <NuxtLink to="/forms" class="text-primary text-sm font-medium hover:underline"
            >All forms</NuxtLink
          >
        </div>
        <div v-if="stats?.topForms?.length" class="overflow-x-auto">
          <table class="w-full text-sm">
            <thead class="text-muted-foreground text-xs">
              <tr class="border-b">
                <th class="px-5 py-2 text-left font-medium">Form</th>
                <th class="px-3 py-2 text-right font-medium">Responses</th>
                <th class="hidden px-3 py-2 text-left font-medium sm:table-cell">Completed</th>
                <th class="px-5 py-2 text-right font-medium">Revenue</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="f in stats.topForms"
                :key="f.id"
                class="hover:bg-muted/40 border-b last:border-0"
              >
                <td class="max-w-[220px] px-5 py-3">
                  <NuxtLink
                    :to="`/forms/${f.id}/submissions`"
                    class="hover:text-primary block truncate font-medium"
                    >{{ f.title }}</NuxtLink
                  >
                  <span class="text-muted-foreground text-xs">
                    {{ f.price > 0 ? kes(f.price) : "Free" }} · {{ f.status }}
                  </span>
                </td>
                <td class="px-3 py-3 text-right tabular-nums">{{ count(f.responses) }}</td>
                <td class="hidden px-3 py-3 sm:table-cell">
                  <div class="flex items-center gap-2">
                    <div class="bg-muted h-1.5 w-20 overflow-hidden rounded-full">
                      <div
                        class="bg-primary h-full rounded-full"
                        :style="{ width: `${f.completionRate ?? 0}%` }"
                      />
                    </div>
                    <span class="text-muted-foreground text-xs tabular-nums">{{
                      pct(f.completionRate)
                    }}</span>
                  </div>
                </td>
                <td class="px-5 py-3 text-right font-medium tabular-nums">{{ kes(f.revenue) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-else class="text-muted-foreground flex flex-col items-center gap-2 p-10 text-sm">
          <FileText class="h-8 w-8 opacity-40" />
          No form activity in the {{ rangeLong }}
          <Button as-child size="sm" variant="outline" class="mt-2">
            <NuxtLink to="/forms/new">Create a form</NuxtLink>
          </Button>
        </div>
      </section>

      <section class="bg-card rounded-xl border">
        <div class="border-b px-5 py-4">
          <h2 class="font-semibold">Money</h2>
          <p class="text-muted-foreground text-xs">All time</p>
        </div>
        <dl class="bg-border grid grid-cols-2 gap-px border-b text-sm">
          <div class="bg-card px-5 py-3">
            <dt class="text-muted-foreground text-xs">Collected</dt>
            <dd class="font-semibold tabular-nums">
              {{ compactKes(stats?.totals.revenueAllTime ?? 0) }}
            </dd>
          </div>
          <div class="bg-card px-5 py-3">
            <dt class="text-muted-foreground text-xs">Paid out to you</dt>
            <dd class="font-semibold tabular-nums">
              {{ compactKes(stats?.payouts.paidOut ?? 0) }}
            </dd>
          </div>
          <div class="bg-card px-5 py-3">
            <dt class="text-muted-foreground text-xs">Payouts in transit</dt>
            <dd class="font-semibold tabular-nums">
              {{ compactKes(stats?.payouts.inTransit ?? 0) }}
            </dd>
          </div>
          <div class="bg-card px-5 py-3">
            <dt class="text-muted-foreground text-xs">Failed payouts</dt>
            <dd
              class="font-semibold tabular-nums"
              :class="stats?.payouts.failedCount ? 'text-red-600 dark:text-red-400' : ''"
            >
              {{ compactKes(stats?.payouts.failedAmount ?? 0) }}
            </dd>
          </div>
        </dl>
        <div class="px-5 py-4">
          <p class="text-muted-foreground mb-3 text-xs font-medium tracking-wide uppercase">
            Latest payments
          </p>
          <ul v-if="stats?.recentPayments?.length" class="space-y-3">
            <li
              v-for="p in stats.recentPayments"
              :key="p.id"
              class="flex items-center gap-3 text-sm"
            >
              <div
                class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"
              >
                <Wallet class="h-4 w-4" />
              </div>
              <div class="min-w-0 flex-1">
                <p class="truncate font-medium">{{ p.formTitle }}</p>
                <p class="text-muted-foreground text-xs">
                  {{ p.receipt || "—" }} · {{ p.phone }} · {{ p.paidAt ? timeAgo(p.paidAt) : "" }}
                </p>
              </div>
              <span class="font-semibold tabular-nums">{{ kes(p.amount) }}</span>
            </li>
          </ul>
          <p v-else class="text-muted-foreground text-sm">No payments yet.</p>
        </div>
      </section>
    </div>

    <!-- Activity + snapshot -->
    <div class="grid gap-4 lg:grid-cols-3">
      <section class="bg-card rounded-xl border lg:col-span-2">
        <div class="border-b px-5 py-4">
          <h2 class="font-semibold">Recent activity</h2>
        </div>
        <div v-if="activityPending && !activity" class="space-y-4 p-5">
          <div v-for="i in 5" :key="i" class="flex gap-3">
            <div class="bg-muted h-8 w-8 animate-pulse rounded-full" />
            <div class="flex-1 space-y-2">
              <div class="bg-muted h-4 w-2/3 animate-pulse rounded" />
              <div class="bg-muted h-3 w-1/4 animate-pulse rounded" />
            </div>
          </div>
        </div>
        <ul v-else-if="activity?.data?.length" class="divide-y">
          <li
            v-for="a in activity.data"
            :key="a.id"
            class="flex items-center gap-3 px-5 py-3 text-sm"
          >
            <div
              class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
              :class="activityOf(a.kind).class"
            >
              <component :is="activityOf(a.kind).icon" class="h-4 w-4" />
            </div>
            <p class="min-w-0 flex-1 truncate">
              <span class="text-muted-foreground">{{ activityOf(a.kind).text(a) }}</span>
              <NuxtLink
                v-if="a.formId"
                :to="`/forms/${a.formId}/submissions`"
                class="hover:text-primary ml-1 font-medium"
                >{{ a.formTitle }}</NuxtLink
              >
            </p>
            <time class="text-muted-foreground shrink-0 text-xs" :datetime="a.at">{{
              timeAgo(a.at)
            }}</time>
          </li>
        </ul>
        <div v-else class="text-muted-foreground flex flex-col items-center gap-2 p-10 text-sm">
          <Inbox class="h-8 w-8 opacity-40" />
          Nothing has happened yet
        </div>
      </section>

      <section class="space-y-4">
        <div class="bg-card rounded-xl border p-5">
          <h2 class="mb-3 font-semibold">Snapshot</h2>
          <dl class="grid grid-cols-2 gap-3 text-sm">
            <div>
              <dt class="text-muted-foreground text-xs">Live forms</dt>
              <dd class="text-lg font-semibold tabular-nums">
                {{ count(stats?.forms.live ?? 0) }}
                <span class="text-muted-foreground text-xs font-normal"
                  >of {{ count(stats?.forms.total ?? 0) }}</span
                >
              </dd>
            </div>
            <div>
              <dt class="text-muted-foreground text-xs">Drafts</dt>
              <dd class="text-lg font-semibold tabular-nums">
                {{ count(stats?.forms.drafts ?? 0) }}
              </dd>
            </div>
            <div>
              <dt class="text-muted-foreground text-xs">All-time responses</dt>
              <dd class="text-lg font-semibold tabular-nums">
                {{ count(stats?.totals.responsesAllTime ?? 0) }}
              </dd>
            </div>
            <div>
              <dt class="text-muted-foreground text-xs">Completion</dt>
              <dd class="text-lg font-semibold tabular-nums">
                {{ pct(stats?.totals.completionRate) }}
              </dd>
            </div>
          </dl>
          <div class="text-muted-foreground mt-4 flex items-center gap-2 border-t pt-3 text-xs">
            <Users class="h-3.5 w-3.5" />
            You've submitted {{ count(stats?.participant.submissionsMade ?? 0) }} forms, lead
            {{ count(stats?.participant.groupsCreated ?? 0) }} and joined
            {{ count(stats?.participant.groupsJoined ?? 0) }} groups.
          </div>
        </div>

        <nav class="bg-card rounded-xl border p-2" aria-label="Quick actions">
          <NuxtLink
            v-for="action in quickActions"
            :key="action.href"
            :to="action.href"
            class="group hover:bg-muted/60 flex items-center gap-3 rounded-lg p-3"
          >
            <div class="bg-primary/10 text-primary rounded-lg p-2">
              <component :is="action.icon" class="h-4 w-4" />
            </div>
            <div class="flex-1">
              <p class="text-sm font-medium">{{ action.name }}</p>
              <p class="text-muted-foreground text-xs">{{ action.description }}</p>
            </div>
            <ArrowRight
              class="text-muted-foreground h-4 w-4 transition-transform group-hover:translate-x-0.5"
            />
          </NuxtLink>
        </nav>
      </section>
    </div>
  </main>
</template>
