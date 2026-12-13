<script setup lang="ts">
  import { useMediaQuery } from "@vueuse/core";
  import {
    Search,
    FileSpreadsheet,
    CreditCard,
    ChevronLeft,
    ChevronRight,
    ChevronDown,
    ChevronUp,
    Eye,
    Edit,
    Filter,
    Calendar,
    X,
    Loader,
    OctagonMinus,
    RotateCwIcon,
    RefreshCw,
    AlertCircle,
    Info,
    DollarSign,
    Truck,
    Package,
    PackageCheck,
    Banknote,
    UserCheck,
    Footprints,
    Undo2,
    ScanLine,
    MessageSquare,
    ArrowUpDown,
    ArrowUp,
    ArrowDown,
    SlidersHorizontal,
  } from "lucide-vue-next";
  import { ref, computed, watch } from "vue";
  import { toast } from "vue-sonner";
  import {
    SORT_OPTIONS,
    activeFilterCount,
    defaultSubmissionFilters,
    filtersFromQuery,
    filtersToQuery,
    resolveDateWindow,
    submitterName,
    type DatePreset,
    type PaymentFilter,
    type SubmissionFilters,
  } from "~~/shared/utils/submission-filters";

  import { NuxtLink } from "#components";
  import { authHeaders } from "~/lib/auth-client";

  definePageMeta({
    middleware: ["auth"],
  });

  const route = useRoute();

  const loading = ref({
    downloadExcel: false,
    submissions: false,
    refreshing: false,
    dispatching: false,
    delivering: false,
    retryingDisbursement: null as string | null,
    checkingIn: null as string | null,
    savingDistance: false,
    sendingSms: false,
  });

  const error = ref<string | null>(null);

  const activeTab = ref("active");

  // Filters live in the URL so a refresh or a shared link shows the same view.
  const router = useRouter();
  const filters = ref<SubmissionFilters>(filtersFromQuery(route.query));
  const moreFiltersOpen = ref(
    ["dispatchStatus", "checkin", "batchId", "hasStoreItems", "amountMin", "amountMax"].some(
      (k) => k in route.query,
    ),
  );
  const PAGE_SIZES = [10, 25, 50, 100];
  const currentPage = ref(Math.max(1, Number(route.query.page) || 1));
  const itemsPerPage = ref(
    PAGE_SIZES.includes(Number(route.query.pageSize)) ? Number(route.query.pageSize) : 25,
  );
  const searchInput = ref(filters.value.search);
  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  watch(searchInput, (v) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => (filters.value.search = v), 200);
  });

  const { data: form } = await useFetch(`/api/forms/${route.params.id}`, {
    method: "get",
    headers: {
      ...(await authHeaders()),
    },
  });
  const acceptingResponses = ref(form.value.acceptResponses);

  const dateWindow = computed(() => resolveDateWindow(filters.value));

  /** Everything the server needs: filters, the resolved local date window and the page. */
  const requestQuery = computed(() => ({
    ...filtersToQuery(filters.value),
    from: dateWindow.value.from?.toISOString(),
    to: dateWindow.value.to?.toISOString(),
    page: currentPage.value,
    pageSize: itemsPerPage.value,
  }));

  // Filtering, sorting and pagination happen on the server; this refetches when they change.
  const {
    data: submissions,
    refresh,
    pending,
  } = await useFetch(`/api/forms/${route.params.id}/submissions`, {
    method: "get",
    headers: {
      ...(await authHeaders()),
    },
    query: requestQuery,
    server: false,
  });

  watch(pending, (isPending) => {
    loading.value.submissions = isPending;
    loading.value.refreshing = isPending;
  });

  const formFields = computed(() => {
    const fromForm = (form.value?.pages ?? [])
      .flatMap((p: any) => p.fields ?? [])
      .filter((f: any) => !f.deletedAt)
      .map((f: any) => ({
        id: f.id,
        label: f.label,
        name: f.name,
        type: f.type,
        orderIndex: f.orderIndex || 0,
      }));
    if (fromForm.length) return fromForm;
    // Fallback: columns from the answers on this page.
    const fieldsMap = new Map();
    for (const submission of submissions.value?.data ?? []) {
      for (const response of submission.responses ?? []) {
        if (!fieldsMap.has(response.field.id)) {
          fieldsMap.set(response.field.id, {
            id: response.field.id,
            label: response.field.label,
            name: response.field.name,
            type: response.field.type,
            orderIndex: response.field.orderIndex || 0,
          });
        }
      }
    }
    return Array.from(fieldsMap.values()).sort((a, b) => a.orderIndex - b.orderIndex);
  });

  const getFieldValue = (submission, fieldId) => {
    if (!submission.responses) return "";
    const response = submission.responses.find((r) => r.fieldId === fieldId);
    return response?.value || "";
  };

  /** Rows on the current page, already filtered and sorted by the server. */
  const paginatedSubmissions = computed(() => submissions.value?.data ?? []);
  const meta = computed(
    () =>
      submissions.value?.meta ?? {
        page: currentPage.value,
        pageSize: itemsPerPage.value,
        total: 0,
        totalPages: 1,
        allTotal: 0,
      },
  );
  const totalPages = computed(() => meta.value.totalPages);
  const matchingTotal = computed(() => meta.value.total);
  const allTotal = computed(() => meta.value.allTotal);

  const paymentTabs = computed(() => {
    const counts: Record<string, number> = submissions.value?.counts ?? { all: 0 };
    const tabs: { value: PaymentFilter; label: string; dot: string }[] = [
      { value: "all", label: "All", dot: "" },
      { value: "paid", label: "Paid", dot: "bg-emerald-500" },
      { value: "awaiting", label: "Awaiting payment", dot: "bg-amber-400" },
      { value: "failed", label: "Payment failed", dot: "bg-red-500" },
      { value: "free", label: "Free", dot: "bg-slate-400" },
      { value: "group", label: "Group", dot: "bg-blue-500" },
    ];
    // Hide tabs that can never match this form, but keep the selected one visible.
    return tabs
      .map((t) => ({ ...t, count: counts[t.value] ?? 0 }))
      .filter(
        (t) =>
          t.value === "all" ||
          t.count > 0 ||
          t.value === filters.value.payment ||
          (t.value === "failed" && Number(form.value?.price) > 0),
      );
  });

  const datePresets: { value: DatePreset; label: string }[] = [
    { value: "any", label: "Any time" },
    { value: "today", label: "Today" },
    { value: "7d", label: "Last 7 days" },
    { value: "30d", label: "Last 30 days" },
    { value: "custom", label: "Custom" },
  ];

  const filterCount = computed(() => activeFilterCount(filters.value));
  const sortLabel = computed(
    () => SORT_OPTIONS.find((o) => o.value === filters.value.sort)?.label ?? "",
  );

  /** Header click: toggle between the two directions of the same column. */
  const toggleSort = (column: "submitted" | "amount") => {
    const f = filters.value;
    if (column === "submitted") f.sort = f.sort === "newest" ? "oldest" : "newest";
    else f.sort = f.sort === "amount_desc" ? "amount_asc" : "amount_desc";
  };

  // Chips describing each active filter, each removable on its own.
  const activeChips = computed(() => {
    const f = filters.value;
    const d = defaultSubmissionFilters();
    const chips: { key: string; label: string; clear: () => void }[] = [];
    if (f.search)
      chips.push({
        key: "search",
        label: `“${f.search}”`,
        clear: () => (searchInput.value = f.search = ""),
      });
    if (f.payment !== "all")
      chips.push({
        key: "payment",
        label: paymentTabs.value.find((t) => t.value === f.payment)?.label ?? f.payment,
        clear: () => (f.payment = "all"),
      });
    if (f.datePreset !== "any") {
      const what = f.dateField === "completedAt" ? "Paid" : "Submitted";
      const label =
        f.datePreset === "custom"
          ? `${what} ${f.dateStart || "…"} → ${f.dateEnd || "…"}`
          : `${what} ${datePresets.find((p) => p.value === f.datePreset)?.label.toLowerCase()}`;
      chips.push({
        key: "date",
        label,
        clear: () => Object.assign(f, { datePreset: "any", dateStart: "", dateEnd: "" }),
      });
    }
    const labels: Record<string, Record<string, string>> = {
      dispatchStatus: { none: "Not dispatched", dispatched: "Dispatched", delivered: "Delivered" },
      checkin: { checked_in: "Checked in", not_checked_in: "Not checked in" },
      hasStoreItems: { yes: "With products", no: "Without products" },
    };
    for (const k of ["dispatchStatus", "checkin", "hasStoreItems"] as const) {
      if (f[k] !== d[k])
        chips.push({ key: k, label: labels[k][f[k]] ?? f[k], clear: () => ((f as any)[k] = d[k]) });
    }
    if (f.batchId !== "all")
      chips.push({
        key: "batch",
        label:
          f.batchId === "unbatched"
            ? "Unbatched"
            : `Batch: ${batches.value?.find((b: any) => b.id === f.batchId)?.name ?? "…"}`,
        clear: () => (f.batchId = "all"),
      });
    if (f.amountMin || f.amountMax)
      chips.push({
        key: "amount",
        label: `KES ${f.amountMin || "0"} – ${f.amountMax || "any"}`,
        clear: () => Object.assign(f, { amountMin: "", amountMax: "" }),
      });
    return chips;
  });

  const relativeTime = (iso: string) => {
    const diff = (Date.now() - new Date(iso).getTime()) / 1000;
    if (diff < 60) return "just now";
    if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
    if (diff < 7 * 86400) return `${Math.floor(diff / 86400)} d ago`;
    return new Date(iso).toLocaleDateString(undefined, {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  };
  const fullDate = (iso?: string | null) =>
    iso
      ? new Date(iso).toLocaleString(undefined, {
          dateStyle: "medium",
          timeStyle: "short",
        })
      : "";

  // Stat cards describe every row matching the filters (all pages), computed in SQL from
  // completed M-Pesa payments. `pricePaid` is the amount charged, never summed as revenue.
  const stats = computed(
    () =>
      submissions.value?.summary ?? {
        total: 0,
        completed: 0,
        pending: 0,
        failedPayment: 0,
        failedAmount: 0,
        awaitingPayment: 0,
        outstanding: 0,
        revenue: 0,
        formFeeRevenue: 0,
        productRevenue: 0,
        withProducts: 0,
        pendingDispatch: 0,
        dispatched: 0,
        delivered: 0,
        checkedIn: 0,
      },
  );

  const completionRate = computed(() =>
    stats.value.total ? Math.round((stats.value.completed / stats.value.total) * 100) : 0,
  );
  const hasStores = computed(
    () => (form.value?.stores?.length ?? 0) > 0 || stats.value.withProducts > 0,
  );

  const paymentBadge: Record<string, { label: string; class: string }> = {
    paid: { label: "Paid", class: "bg-green-100 text-green-800 hover:bg-green-100" },
    free: { label: "Free", class: "bg-slate-100 text-slate-700 hover:bg-slate-100" },
    partial: { label: "Part paid", class: "bg-amber-100 text-amber-800 hover:bg-amber-100" },
    unpaid: {
      label: "Awaiting payment",
      class: "bg-yellow-100 text-yellow-800 hover:bg-yellow-100",
    },
    failed: { label: "Payment failed", class: "bg-red-100 text-red-800 hover:bg-red-100" },
    group: { label: "Group", class: "bg-blue-100 text-blue-800 hover:bg-blue-100" },
  };
  const getPaymentBadge = (submission: any) =>
    paymentBadge[submission.totals?.paymentStatus] ?? {
      label: submission.status ?? "unknown",
      class: "",
    };

  // Phones get a card list; the wide table needs room.
  const isMobile = useMediaQuery("(max-width: 767px)");

  /** Page numbers to show, with "…" gaps: 1 … 4 5 [6] 7 8 … 20 */
  const pageItems = computed(() => {
    const total = totalPages.value;
    const cur = currentPage.value;
    const pages = new Set([1, total, cur - 1, cur, cur + 1].filter((p) => p >= 1 && p <= total));
    if (cur <= 3) [2, 3, 4].forEach((p) => p <= total && pages.add(p));
    if (cur >= total - 2) [total - 3, total - 2, total - 1].forEach((p) => p >= 1 && pages.add(p));
    const sorted = [...pages].sort((a, b) => a - b);
    const out: (number | "gap")[] = [];
    sorted.forEach((p, i) => {
      if (i && p - sorted[i - 1] > 1) out.push("gap");
      out.push(p);
    });
    return out;
  });

  const goToPage = (p: number) => {
    currentPage.value = Math.min(Math.max(1, p), totalPages.value);
  };

  const formatCurrency = (amount: number) => {
    return `KES ${Math.round(amount || 0).toLocaleString()}`;
  };

  const clearFilters = () => {
    // Keep the chosen sort; only filters are cleared.
    filters.value = { ...defaultSubmissionFilters(), sort: filters.value.sort };
    searchInput.value = "";
  };

  // Changing a filter, the sort or the page size starts again at page 1.
  watch(filters, () => (currentPage.value = 1), { deep: true });
  watch(itemsPerPage, () => (currentPage.value = 1));

  // Mirror the whole view into the URL so refresh and shared links show the same page.
  watch(
    [filters, currentPage, itemsPerPage],
    () => {
      router.replace({
        query: {
          ...filtersToQuery(filters.value),
          ...(currentPage.value > 1 ? { page: String(currentPage.value) } : {}),
          ...(itemsPerPage.value !== 25 ? { pageSize: String(itemsPerPage.value) } : {}),
        },
      });
    },
    { deep: true },
  );

  // If rows were removed and the current page no longer exists, step back.
  watch(totalPages, (t) => {
    if (currentPage.value > t) currentPage.value = t;
  });

  const formatFieldValue = (value, fieldType) => {
    if (!value) return "-";
    switch (fieldType) {
      case "date":
        return new Date(value).toLocaleDateString();
      case "textarea":
        return value.length > 50 ? value.substring(0, 50) + "..." : value;
      default:
        return value;
    }
  };

  const downloadExcel = async (scope: "page" | "all") => {
    loading.value.downloadExcel = true;
    try {
      const res = await $fetch.raw(`/api/forms/${route.params.id}/submissions/excel`, {
        method: "GET",
        responseType: "blob",
        query: { ...requestQuery.value, scope },
      });
      const blob = new Blob([res._data as Blob], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      const disposition = res.headers.get("content-disposition") ?? "";
      const name = /filename=([^;]+)/.exec(disposition)?.[1]?.trim() ?? "submissions.xlsx";
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(
        `Exported ${res.headers.get("x-total-rows") ?? ""} submissions`.replace("  ", " "),
      );
    } catch (e: any) {
      toast.error("Export failed. Please try again.");
    } finally {
      loading.value.downloadExcel = false;
    }
  };

  const toggleReponse = async () => {
    try {
      const res = await $fetch(`/api/forms/${form.value.id}/accept`, {
        method: "post",
      });
      toast.success(res.message);
      acceptingResponses.value = !acceptingResponses.value;
      await refresh();
    } catch (e) {}
  };

  // Dispatch dialog state
  const dispatchDialogOpen = ref(false);
  const dispatchForm = ref({
    submissionId: "",
    dispatchedBy: "",
    dispatchDate: new Date().toISOString().split("T")[0],
    notes: "",
  });

  const openDispatchDialog = (submission) => {
    dispatchForm.value = {
      submissionId: submission.id,
      dispatchedBy: "",
      dispatchDate: new Date().toISOString().split("T")[0],
      notes: "",
    };
    dispatchDialogOpen.value = true;
  };

  const submitDispatch = async () => {
    if (!dispatchForm.value.dispatchedBy || !dispatchForm.value.dispatchDate) {
      toast.error("Please fill in all required fields");
      return;
    }
    loading.value.dispatching = true;
    try {
      await $fetch(
        `/api/forms/${route.params.id}/submissions/${dispatchForm.value.submissionId}/dispatch`,
        {
          method: "POST",
          body: {
            dispatchedBy: dispatchForm.value.dispatchedBy,
            dispatchDate: dispatchForm.value.dispatchDate,
            notes: dispatchForm.value.notes,
          },
        },
      );
      toast.success("Submission dispatched successfully");
      dispatchDialogOpen.value = false;
      await refresh();
    } catch (e: any) {
      toast.error(e.data?.message || "Failed to dispatch");
    } finally {
      loading.value.dispatching = false;
    }
  };

  // Deliver dialog state
  const deliverDialogOpen = ref(false);
  const deliverForm = ref({
    submissionId: "",
    deliveryDate: new Date().toISOString().split("T")[0],
  });

  const openDeliverDialog = (submission) => {
    deliverForm.value = {
      submissionId: submission.id,
      deliveryDate: new Date().toISOString().split("T")[0],
    };
    deliverDialogOpen.value = true;
  };

  const submitDeliver = async () => {
    if (!deliverForm.value.deliveryDate) {
      toast.error("Please set a delivery date");
      return;
    }
    loading.value.delivering = true;
    try {
      await $fetch(
        `/api/forms/${route.params.id}/submissions/${deliverForm.value.submissionId}/dispatch/deliver`,
        {
          method: "POST",
          body: {
            deliveryDate: deliverForm.value.deliveryDate,
          },
        },
      );
      toast.success("Marked as delivered");
      deliverDialogOpen.value = false;
      await refresh();
    } catch (e: any) {
      toast.error(e.data?.message || "Failed to mark as delivered");
    } finally {
      loading.value.delivering = false;
    }
  };

  // Event check-in (stored on submission.metadata.checkin)
  const getCheckin = (submission) => submission.metadata?.checkin || null;

  const updateLocalCheckin = (submission, checkin) => {
    submission.metadata = { ...submission.metadata, checkin };
  };

  const checkIn = async (submission) => {
    loading.value.checkingIn = submission.id;
    try {
      const res: any = await $fetch(
        `/api/forms/${route.params.id}/submissions/${submission.id}/checkin`,
        { method: "POST" },
      );
      updateLocalCheckin(submission, res.checkin);
      const name = submission.submitter?.name || "Participant";
      if (res.alreadyCheckedIn) {
        toast.warning(
          `${name} was already checked in at ${new Date(res.checkin.checkedInAt).toLocaleTimeString()}`,
        );
      } else {
        toast.success(`${name} checked in`);
      }
    } catch (e: any) {
      toast.error(e.data?.statusMessage || e.data?.message || "Failed to check in");
    } finally {
      loading.value.checkingIn = null;
    }
  };

  const undoCheckIn = async (submission) => {
    if (!confirm("Undo check-in for this participant?")) return;
    loading.value.checkingIn = submission.id;
    try {
      const res: any = await $fetch(
        `/api/forms/${route.params.id}/submissions/${submission.id}/checkin`,
        { method: "DELETE" },
      );
      updateLocalCheckin(submission, res.checkin);
      toast.success("Check-in undone");
    } catch (e: any) {
      toast.error(e.data?.statusMessage || e.data?.message || "Failed to undo check-in");
    } finally {
      loading.value.checkingIn = null;
    }
  };

  // QR scanner
  const scanDialogOpen = ref(false);
  const onScanCheckedIn = (res: any) => {
    const submission = submissions.value?.data?.find((s) => s.id === res.submissionId);
    if (submission && res.checkin) updateLocalCheckin(submission, res.checkin);
    else refresh(); // checked-in person is on another page: refresh counts
  };

  // SMS participants their personal link (QR pass / submit distance)
  const smsDialogOpen = ref(false);
  const smsForm = ref({ kind: "distance" as "pass" | "distance", resend: false });
  const smsResult = ref<any>(null);

  const smsRecipientCount = computed(() => {
    const { kind, resend } = smsForm.value;
    const audience = submissions.value?.smsAudience?.[kind];
    return audience ? (resend ? audience.all : audience.unsent) : 0;
  });

  const openSmsDialog = (kind: "pass" | "distance") => {
    smsForm.value = { kind, resend: false };
    smsResult.value = null;
    smsDialogOpen.value = true;
  };

  const sendSms = async () => {
    loading.value.sendingSms = true;
    try {
      smsResult.value = await $fetch(`/api/forms/${route.params.id}/checkin/sms`, {
        method: "POST",
        body: smsForm.value,
      });
      toast.success(smsResult.value.message);
      await refresh();
    } catch (e: any) {
      toast.error(e.data?.statusMessage || e.data?.message || "Failed to send SMS");
    } finally {
      loading.value.sendingSms = false;
    }
  };

  const distanceDialogOpen = ref(false);
  const distanceForm = ref({ submission: null as any, distanceKm: "" as string | number });

  const openDistanceDialog = (submission) => {
    const current = getCheckin(submission)?.distanceKm;
    distanceForm.value = { submission, distanceKm: current ?? "" };
    distanceDialogOpen.value = true;
  };

  const submitDistance = async () => {
    const submission = distanceForm.value.submission;
    if (!submission) return;
    loading.value.savingDistance = true;
    try {
      const res: any = await $fetch(
        `/api/forms/${route.params.id}/submissions/${submission.id}/distance`,
        {
          method: "PATCH",
          body: {
            distanceKm: distanceForm.value.distanceKm === "" ? null : distanceForm.value.distanceKm,
          },
        },
      );
      updateLocalCheckin(submission, res.checkin);
      toast.success("Distance saved");
      distanceDialogOpen.value = false;
    } catch (e: any) {
      toast.error(e.data?.statusMessage || e.data?.message || "Failed to save distance");
    } finally {
      loading.value.savingDistance = false;
    }
  };

  const getDispatchBadge = (submission) => {
    if (!submission.storeResponses?.length) return null;
    const status = submission.dispatch?.status;
    if (!status)
      return {
        label: "Pending Dispatch",
        variant: "outline",
        class: "text-yellow-700 border-yellow-300",
      };
    if (status === "dispatched")
      return { label: "Dispatched", variant: "outline", class: "text-blue-700 border-blue-300" };
    if (status === "delivered")
      return { label: "Delivered", variant: "outline", class: "text-green-700 border-green-300" };
    return null;
  };

  const getLatestDisbursement = (submission: any) => {
    const rows: any[] = [];
    for (const fp of submission.payments || []) {
      for (const d of fp.payment?.disbursements || []) {
        rows.push(d);
      }
    }
    if (!rows.length) return null;
    return rows.sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    )[0];
  };

  const hasCompletedPayment = (submission: any) => {
    return (submission.payments || []).some((fp: any) => fp.payment?.status === "completed");
  };

  const getDisbursementBadge = (submission: any) => {
    if (!hasCompletedPayment(submission)) return null;
    const d = getLatestDisbursement(submission);
    if (!d) {
      return {
        label: "Not disbursed",
        class: "text-amber-700 border-amber-300",
      };
    }
    const map: Record<string, { label: string; class: string }> = {
      completed: { label: "Disbursed", class: "text-green-700 border-green-300" },
      failed: { label: "Disburse failed", class: "text-red-700 border-red-300" },
      processing: { label: "Disbursing", class: "text-blue-700 border-blue-300" },
      pending: { label: "Disburse pending", class: "text-yellow-700 border-yellow-300" },
    };
    return map[d.status] || { label: d.status, class: "" };
  };

  const canRetryDisbursement = (submission: any) => {
    if (!hasCompletedPayment(submission)) return false;
    const d = getLatestDisbursement(submission);
    return !d || d.status === "failed";
  };

  const retryDisbursement = async (submission: any) => {
    loading.value.retryingDisbursement = submission.id;
    try {
      const res = await $fetch(
        `/api/forms/${route.params.id}/submissions/${submission.id}/retry-disbursement`,
        {
          method: "POST",
          headers: { ...(await authHeaders()) },
        },
      );
      toast.success((res as any)?.message || "Disbursement retry initiated");
      await refresh();
    } catch (e: any) {
      toast.error(e.data?.message || e.message || "Failed to retry disbursement");
    } finally {
      loading.value.retryingDisbursement = null;
    }
  };

  // Synced scroll for top and bottom scrollbars
  const topScrollRef = ref<HTMLElement | null>(null);
  const mainScrollRef = ref<HTMLElement | null>(null);
  const bottomScrollRef = ref<HTMLElement | null>(null);
  const isSyncing = ref(false);

  const syncScroll = (source: "top" | "main" | "bottom") => {
    if (isSyncing.value) return;
    isSyncing.value = true;
    const scrollLeft =
      source === "top"
        ? topScrollRef.value?.scrollLeft
        : source === "bottom"
          ? bottomScrollRef.value?.scrollLeft
          : mainScrollRef.value?.scrollLeft;

    if (scrollLeft !== undefined) {
      if (source !== "top" && topScrollRef.value) topScrollRef.value.scrollLeft = scrollLeft;
      if (source !== "main" && mainScrollRef.value) mainScrollRef.value.scrollLeft = scrollLeft;
      if (source !== "bottom" && bottomScrollRef.value)
        bottomScrollRef.value.scrollLeft = scrollLeft;
    }
    nextTick(() => {
      isSyncing.value = false;
    });
  };

  // Batch dispatch
  const selectedSubmissions = ref<Set<string>>(new Set());
  const batchDialogOpen = ref(false);
  const batchForm = ref({
    name: "",
    notes: "",
  });

  const { data: batchesData, refresh: refreshBatches } = await useFetch(
    `/api/forms/${route.params.id}/batches`,
    {
      method: "get",
      headers: { ...(await authHeaders()) },
      server: false,
    },
  );

  const batches = computed(() => batchesData.value?.data || []);

  const toggleSelect = (submissionId: string) => {
    if (selectedSubmissions.value.has(submissionId)) {
      selectedSubmissions.value.delete(submissionId);
    } else {
      selectedSubmissions.value.add(submissionId);
    }
    selectedSubmissions.value = new Set(selectedSubmissions.value);
  };

  const toggleSelectAll = () => {
    const productSubmissions = paginatedSubmissions.value.filter(
      (s) => s.storeResponses?.length > 0 && !s.dispatch,
    );
    if (productSubmissions.every((s) => selectedSubmissions.value.has(s.id))) {
      productSubmissions.forEach((s) => selectedSubmissions.value.delete(s.id));
    } else {
      productSubmissions.forEach((s) => selectedSubmissions.value.add(s.id));
    }
    selectedSubmissions.value = new Set(selectedSubmissions.value);
  };

  const allSelected = computed(() => {
    const productSubmissions = paginatedSubmissions.value.filter(
      (s) => s.storeResponses?.length > 0 && !s.dispatch,
    );
    return (
      productSubmissions.length > 0 &&
      productSubmissions.every((s) => selectedSubmissions.value.has(s.id))
    );
  });

  const openBatchDialog = () => {
    batchForm.value = { name: "", notes: "" };
    batchDialogOpen.value = true;
  };

  const createBatch = async () => {
    if (!batchForm.value.name || selectedSubmissions.value.size === 0) {
      toast.error("Please enter a batch name and select submissions");
      return;
    }
    try {
      await $fetch(`/api/forms/${route.params.id}/batches`, {
        method: "POST",
        body: {
          name: batchForm.value.name,
          submissionIds: Array.from(selectedSubmissions.value),
          notes: batchForm.value.notes,
        },
      });
      toast.success("Batch created successfully");
      batchDialogOpen.value = false;
      selectedSubmissions.value = new Set();
      await refreshBatches();
    } catch (e: any) {
      toast.error(e.data?.message || "Failed to create batch");
    }
  };

  const batchDispatchDialogOpen = ref(false);
  const batchDispatchForm = ref({
    batchId: "",
    dispatchedBy: "",
    dispatchDate: new Date().toISOString().split("T")[0],
  });

  const openBatchDispatchDialog = (batch: any) => {
    batchDispatchForm.value = {
      batchId: batch.id,
      dispatchedBy: "",
      dispatchDate: new Date().toISOString().split("T")[0],
    };
    batchDispatchDialogOpen.value = true;
  };

  const submitBatchDispatch = async () => {
    if (!batchDispatchForm.value.dispatchedBy || !batchDispatchForm.value.dispatchDate) {
      toast.error("Please fill in all required fields");
      return;
    }
    try {
      await $fetch(
        `/api/forms/${route.params.id}/batches/${batchDispatchForm.value.batchId}/dispatch`,
        {
          method: "POST",
          body: {
            dispatchedBy: batchDispatchForm.value.dispatchedBy,
            dispatchDate: batchDispatchForm.value.dispatchDate,
          },
        },
      );
      toast.success("Batch dispatched successfully");
      batchDispatchDialogOpen.value = false;
      await refreshBatches();
      await refresh();
    } catch (e: any) {
      toast.error(e.data?.message || "Failed to dispatch batch");
    }
  };

  const batchDeliverDialogOpen = ref(false);
  const batchDeliverForm = ref({
    batchId: "",
    deliveryDate: new Date().toISOString().split("T")[0],
  });

  const openBatchDeliverDialog = (batch: any) => {
    batchDeliverForm.value = {
      batchId: batch.id,
      deliveryDate: new Date().toISOString().split("T")[0],
    };
    batchDeliverDialogOpen.value = true;
  };

  const submitBatchDeliver = async () => {
    if (!batchDeliverForm.value.deliveryDate) {
      toast.error("Please set a delivery date");
      return;
    }
    try {
      await $fetch(
        `/api/forms/${route.params.id}/batches/${batchDeliverForm.value.batchId}/deliver`,
        {
          method: "POST",
          body: { deliveryDate: batchDeliverForm.value.deliveryDate },
        },
      );
      toast.success("Batch marked as delivered");
      batchDeliverDialogOpen.value = false;
      await refreshBatches();
      await refresh();
    } catch (e: any) {
      toast.error(e.data?.message || "Failed to deliver batch");
    }
  };
</script>

<template>
  <div>
    <main class="container mx-auto max-w-[1440px] px-4 py-8">
      <!-- Header Section -->
      <div class="mb-6">
        <div class="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div class="min-w-0">
            <p class="text-muted-foreground text-sm font-medium">Submissions</p>
            <h1 class="text-foreground truncate text-2xl font-bold sm:text-3xl">
              {{ form?.title }}
            </h1>
            <p class="text-muted-foreground mt-1 text-sm">
              {{ allTotal.toLocaleString() }} responses · {{ formFields.length }} fields
            </p>
          </div>

          <div class="flex flex-wrap items-center gap-3">
            <!-- Accepting responses toggle -->
            <div class="flex items-center gap-2">
              <span class="text-muted-foreground text-sm font-medium">Accepting Responses</span>
              <Switch @click="toggleReponse()" v-model="acceptingResponses" />
            </div>

            <!-- Event check-in -->
            <Button size="sm" class="gap-2" @click="scanDialogOpen = true">
              <ScanLine class="h-4 w-4" />
              <span>Scan QR</span>
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger as-child>
                <Button size="sm" variant="outline" class="gap-2">
                  <MessageSquare class="h-4 w-4" />
                  <span class="hidden sm:inline">SMS</span>
                  <ChevronDown class="h-3 w-3" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem @click="openSmsDialog('pass')">
                  Send check-in QR passes
                </DropdownMenuItem>
                <DropdownMenuItem @click="openSmsDialog('distance')">
                  Ask checked-in people for distance
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <!-- Refresh button -->
            <Button
              @click.prevent="refresh()"
              size="sm"
              variant="outline"
              class="gap-2"
              :disabled="loading.refreshing"
            >
              <Loader v-if="loading.refreshing" class="animate-spin" />
              <RefreshCw v-else class="h-4 w-4" />
              <span class="hidden sm:inline">Refresh</span>
            </Button>

            <!-- Export buttons -->
            <DropdownMenu>
              <DropdownMenuTrigger as-child>
                <Button
                  size="sm"
                  variant="outline"
                  class="gap-2"
                  :disabled="loading.downloadExcel || !matchingTotal"
                >
                  <Loader v-if="loading.downloadExcel" class="h-4 w-4 animate-spin" />
                  <FileSpreadsheet v-else class="h-4 w-4" />
                  <span class="hidden sm:inline">Export</span>
                  <ChevronDown class="h-3 w-3" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" class="w-64">
                <DropdownMenuItem @click="downloadExcel('page')">
                  <div>
                    <p class="font-medium">This page</p>
                    <p class="text-muted-foreground text-xs">
                      Page {{ meta.page }} · {{ paginatedSubmissions.length }} rows, as shown
                    </p>
                  </div>
                </DropdownMenuItem>
                <DropdownMenuItem @click="downloadExcel('all')">
                  <div>
                    <p class="font-medium">All matching</p>
                    <p class="text-muted-foreground text-xs">
                      {{ matchingTotal.toLocaleString() }} rows across {{ totalPages }} page{{
                        totalPages === 1 ? "" : "s"
                      }}, same filters & order
                    </p>
                  </div>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              v-if="form?.calculateTat"
              :to="`/forms/${route.params.id}/submissions/tat`"
              :as="NuxtLink"
              size="sm"
              variant="outline"
              class="gap-2"
            >
              <RotateCwIcon class="h-4 w-4" />
              <span class="hidden sm:inline">Manage TAT</span>
            </Button>
          </div>
        </div>
      </div>

      <!-- Dashboard Stats (respect the active filters) -->
      <div class="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Card class="p-5">
          <div class="flex items-start justify-between gap-2">
            <div>
              <p class="text-muted-foreground text-sm font-medium">Responses</p>
              <p class="text-2xl font-bold">{{ stats.total.toLocaleString() }}</p>
              <p class="text-muted-foreground mt-1 text-xs">
                {{ stats.completed }} completed · {{ completionRate }}%
              </p>
            </div>
            <div class="flex h-8 w-8 items-center justify-center rounded-full bg-blue-100">
              <FileSpreadsheet class="h-4 w-4 text-blue-600" />
            </div>
          </div>
        </Card>

        <Card class="p-5">
          <div class="flex items-start justify-between gap-2">
            <div>
              <p class="text-muted-foreground text-sm font-medium">Collected</p>
              <p class="text-2xl font-bold text-green-600">{{ formatCurrency(stats.revenue) }}</p>
              <p v-if="hasStores" class="text-muted-foreground mt-1 text-xs">
                Fees {{ formatCurrency(stats.formFeeRevenue) }} · Products
                {{ formatCurrency(stats.productRevenue) }}
              </p>
              <p v-else class="text-muted-foreground mt-1 text-xs">Completed M-Pesa payments</p>
            </div>
            <div class="flex h-8 w-8 items-center justify-center rounded-full bg-green-100">
              <CreditCard class="h-4 w-4 text-green-600" />
            </div>
          </div>
        </Card>

        <Card class="p-5">
          <div class="flex items-start justify-between gap-2">
            <div>
              <p class="text-muted-foreground text-sm font-medium">Awaiting payment</p>
              <p class="text-2xl font-bold text-yellow-600">{{ stats.awaitingPayment }}</p>
              <p class="text-muted-foreground mt-1 text-xs">
                {{ formatCurrency(stats.outstanding) }} outstanding
              </p>
            </div>
            <div class="flex h-8 w-8 items-center justify-center rounded-full bg-yellow-100">
              <Loader class="h-4 w-4 text-yellow-600" />
            </div>
          </div>
        </Card>

        <Card class="p-5">
          <div class="flex items-start justify-between gap-2">
            <div>
              <p class="text-muted-foreground text-sm font-medium">Failed payments</p>
              <p
                class="text-2xl font-bold"
                :class="stats.failedPayment ? 'text-red-600' : 'text-muted-foreground'"
              >
                {{ stats.failedPayment }}
              </p>
              <p class="text-muted-foreground mt-1 text-xs">
                {{ formatCurrency(stats.failedAmount) }} not collected
              </p>
            </div>
            <div class="flex h-8 w-8 items-center justify-center rounded-full bg-red-100">
              <CreditCard class="h-4 w-4 text-red-600" />
            </div>
          </div>
        </Card>

        <template v-if="hasStores">
          <Card class="p-5">
            <div class="flex items-start justify-between gap-2">
              <div>
                <p class="text-muted-foreground text-sm font-medium">Pending dispatch</p>
                <p class="text-2xl font-bold text-yellow-600">{{ stats.pendingDispatch }}</p>
                <p class="text-muted-foreground mt-1 text-xs">
                  of {{ stats.withProducts }} with products
                </p>
              </div>
              <div class="flex h-8 w-8 items-center justify-center rounded-full bg-yellow-100">
                <Package class="h-4 w-4 text-yellow-600" />
              </div>
            </div>
          </Card>

          <Card class="p-5">
            <div class="flex items-start justify-between gap-2">
              <div>
                <p class="text-muted-foreground text-sm font-medium">Dispatched</p>
                <p class="text-2xl font-bold text-blue-600">{{ stats.dispatched }}</p>
              </div>
              <div class="flex h-8 w-8 items-center justify-center rounded-full bg-blue-100">
                <Truck class="h-4 w-4 text-blue-600" />
              </div>
            </div>
          </Card>

          <Card class="p-5">
            <div class="flex items-start justify-between gap-2">
              <div>
                <p class="text-muted-foreground text-sm font-medium">Delivered</p>
                <p class="text-2xl font-bold text-green-600">{{ stats.delivered }}</p>
              </div>
              <div class="flex h-8 w-8 items-center justify-center rounded-full bg-green-100">
                <PackageCheck class="h-4 w-4 text-green-600" />
              </div>
            </div>
          </Card>
        </template>

        <Card v-if="stats.checkedIn" class="p-5">
          <div class="flex items-start justify-between gap-2">
            <div>
              <p class="text-muted-foreground text-sm font-medium">Checked in</p>
              <p class="text-2xl font-bold">{{ stats.checkedIn }}</p>
              <p class="text-muted-foreground mt-1 text-xs">
                {{ stats.total ? Math.round((stats.checkedIn / stats.total) * 100) : 0 }}% of
                responses
              </p>
            </div>
            <div class="flex h-8 w-8 items-center justify-center rounded-full bg-green-100">
              <Eye class="h-4 w-4 text-green-600" />
            </div>
          </div>
        </Card>
      </div>

      <!-- Tabs -->
      <Card class="mb-6">
        <Tabs v-model="activeTab" class="w-full">
          <TabsList class="grid w-full grid-cols-2">
            <TabsTrigger value="active">Submissions</TabsTrigger>
            <TabsTrigger value="batches">Batches</TabsTrigger>
          </TabsList>
          <TabsContent value="active" class="mt-6">
            <!-- Filters -->
            <Card class="mb-4 gap-0 overflow-hidden p-0">
              <!-- Payment tabs with live counts -->
              <div
                class="flex gap-1 overflow-x-auto border-b px-3 pt-3"
                role="tablist"
                aria-label="Filter by payment"
              >
                <button
                  v-for="tab in paymentTabs"
                  :key="tab.value"
                  type="button"
                  role="tab"
                  :aria-selected="filters.payment === tab.value"
                  class="-mb-px flex shrink-0 items-center gap-2 border-b-2 px-3 pb-2.5 text-sm font-medium whitespace-nowrap transition-colors"
                  :class="
                    filters.payment === tab.value
                      ? 'border-primary text-foreground'
                      : 'text-muted-foreground hover:text-foreground border-transparent'
                  "
                  @click="filters.payment = tab.value"
                >
                  <span v-if="tab.dot" class="h-2 w-2 rounded-full" :class="tab.dot" />
                  {{ tab.label }}
                  <span
                    class="rounded-full px-1.5 py-0.5 text-[11px] tabular-nums"
                    :class="
                      filters.payment === tab.value
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-muted text-muted-foreground'
                    "
                    >{{ tab.count }}</span
                  >
                </button>
              </div>

              <!-- Toolbar -->
              <div class="flex flex-col gap-3 p-3 lg:flex-row lg:items-center">
                <div class="relative flex-1">
                  <Search
                    class="text-muted-foreground absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2"
                  />
                  <Input
                    v-model="searchInput"
                    type="text"
                    enterkeyhint="search"
                    placeholder="Search name, email, phone, receipt or any answer…"
                    class="h-10 pr-9 pl-9"
                    aria-label="Search submissions"
                  />
                  <button
                    v-if="searchInput"
                    type="button"
                    class="text-muted-foreground hover:text-foreground absolute top-1/2 right-2.5 -translate-y-1/2"
                    aria-label="Clear search"
                    @click="searchInput = ''"
                  >
                    <X class="h-4 w-4" />
                  </button>
                </div>

                <div class="flex flex-wrap items-center gap-2">
                  <!-- Date presets -->
                  <div
                    class="bg-muted inline-flex max-w-full overflow-x-auto rounded-lg p-1"
                    role="group"
                    aria-label="Date range"
                  >
                    <button
                      v-for="p in datePresets"
                      :key="p.value"
                      type="button"
                      class="rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors"
                      :class="
                        filters.datePreset === p.value
                          ? 'bg-background text-foreground shadow-sm'
                          : 'text-muted-foreground hover:text-foreground'
                      "
                      :aria-pressed="filters.datePreset === p.value"
                      @click="filters.datePreset = p.value"
                    >
                      {{ p.label }}
                    </button>
                  </div>

                  <!-- Sort -->
                  <Select v-model="filters.sort">
                    <SelectTrigger class="h-9 w-[210px]" aria-label="Sort submissions">
                      <ArrowUpDown class="text-muted-foreground mr-1 h-4 w-4" />
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem v-for="o in SORT_OPTIONS" :key="o.value" :value="o.value">
                        {{ o.label }}
                      </SelectItem>
                    </SelectContent>
                  </Select>

                  <Button
                    variant="outline"
                    size="sm"
                    class="h-9 gap-2"
                    :aria-expanded="moreFiltersOpen"
                    @click="moreFiltersOpen = !moreFiltersOpen"
                  >
                    <SlidersHorizontal class="h-4 w-4" />
                    Filters
                    <span
                      v-if="filterCount"
                      class="bg-primary text-primary-foreground rounded-full px-1.5 text-[11px]"
                      >{{ filterCount }}</span
                    >
                  </Button>
                </div>
              </div>

              <!-- Custom dates + which date to use -->
              <div
                v-if="filters.datePreset !== 'any'"
                class="bg-muted/30 flex flex-wrap items-center gap-3 border-t px-3 py-2.5 text-sm"
              >
                <span class="text-muted-foreground">Filter by</span>
                <div class="bg-background inline-flex rounded-md border p-0.5">
                  <button
                    v-for="opt in [
                      { v: 'submittedAt', l: 'Submitted date' },
                      { v: 'completedAt', l: 'Paid / completed date' },
                    ]"
                    :key="opt.v"
                    type="button"
                    class="rounded px-2 py-0.5 text-xs font-medium"
                    :class="
                      filters.dateField === opt.v
                        ? 'bg-primary text-primary-foreground'
                        : 'text-muted-foreground hover:text-foreground'
                    "
                    @click="filters.dateField = opt.v as any"
                  >
                    {{ opt.l }}
                  </button>
                </div>
                <template v-if="filters.datePreset === 'custom'">
                  <label class="flex items-center gap-2">
                    <span class="text-muted-foreground text-xs">From</span>
                    <Input
                      v-model="filters.dateStart"
                      type="date"
                      class="h-8 w-[150px]"
                      :max="filters.dateEnd || undefined"
                    />
                  </label>
                  <label class="flex items-center gap-2">
                    <span class="text-muted-foreground text-xs">To</span>
                    <Input
                      v-model="filters.dateEnd"
                      type="date"
                      class="h-8 w-[150px]"
                      :min="filters.dateStart || undefined"
                    />
                  </label>
                </template>
              </div>

              <!-- More filters -->
              <div
                v-if="moreFiltersOpen"
                class="grid grid-cols-1 gap-4 border-t p-4 sm:grid-cols-2 lg:grid-cols-4"
              >
                <div v-if="hasStores" class="space-y-1.5">
                  <Label class="text-xs">Dispatch</Label>
                  <Select v-model="filters.dispatchStatus">
                    <SelectTrigger class="h-9"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Any</SelectItem>
                      <SelectItem value="none">Not dispatched</SelectItem>
                      <SelectItem value="dispatched">Dispatched</SelectItem>
                      <SelectItem value="delivered">Delivered</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div v-if="hasStores" class="space-y-1.5">
                  <Label class="text-xs">Batch</Label>
                  <Select v-model="filters.batchId">
                    <SelectTrigger class="h-9"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Any batch</SelectItem>
                      <SelectItem value="unbatched">Unbatched</SelectItem>
                      <SelectItem v-for="batch in batches" :key="batch.id" :value="batch.id">
                        {{ batch.name }}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div v-if="hasStores" class="space-y-1.5">
                  <Label class="text-xs">Products</Label>
                  <Select v-model="filters.hasStoreItems">
                    <SelectTrigger class="h-9"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Any</SelectItem>
                      <SelectItem value="yes">With products</SelectItem>
                      <SelectItem value="no">Without products</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div class="space-y-1.5">
                  <Label class="text-xs">Check-in</Label>
                  <Select v-model="filters.checkin">
                    <SelectTrigger class="h-9"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Any</SelectItem>
                      <SelectItem value="checked_in">Checked in</SelectItem>
                      <SelectItem value="not_checked_in">Not checked in</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div class="space-y-1.5">
                  <Label class="text-xs">Amount due (KES)</Label>
                  <div class="flex items-center gap-2">
                    <Input
                      v-model="filters.amountMin"
                      type="number"
                      inputmode="numeric"
                      min="0"
                      placeholder="Min"
                      class="h-9"
                      aria-label="Minimum amount"
                    />
                    <span class="text-muted-foreground">–</span>
                    <Input
                      v-model="filters.amountMax"
                      type="number"
                      inputmode="numeric"
                      min="0"
                      placeholder="Max"
                      class="h-9"
                      aria-label="Maximum amount"
                    />
                  </div>
                </div>
              </div>

              <!-- Active filter chips + result summary -->
              <div
                class="bg-muted/20 flex flex-wrap items-center gap-2 border-t px-3 py-2.5 text-sm"
              >
                <span class="text-muted-foreground" aria-live="polite">
                  <span class="text-foreground font-semibold tabular-nums">{{
                    matchingTotal.toLocaleString()
                  }}</span>
                  of {{ allTotal.toLocaleString() }} ·
                  {{ sortLabel.toLowerCase() }}
                </span>
                <button
                  v-for="chip in activeChips"
                  :key="chip.key"
                  type="button"
                  class="bg-background hover:border-destructive/50 hover:text-destructive group inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs transition-colors"
                  :aria-label="`Remove filter ${chip.label}`"
                  @click="chip.clear()"
                >
                  {{ chip.label }}
                  <X class="h-3 w-3 opacity-60 group-hover:opacity-100" />
                </button>
                <button
                  v-if="activeChips.length"
                  type="button"
                  class="text-primary text-xs font-medium hover:underline"
                  @click="clearFilters"
                >
                  Clear all
                </button>
                <Button
                  v-if="selectedSubmissions.size > 0"
                  size="sm"
                  variant="outline"
                  class="ml-auto h-8 gap-2 border-blue-200 text-blue-600"
                  @click="openBatchDialog"
                >
                  <Package class="h-4 w-4" />
                  Create batch ({{ selectedSubmissions.size }})
                </Button>
              </div>
            </Card>

            <!-- Enhanced Table Section with Dynamic Columns -->
            <Card
              class="relative overflow-hidden transition-opacity"
              :class="pending && submissions ? 'pointer-events-none opacity-60' : ''"
              :aria-busy="pending"
            >
              <div
                v-if="pending && submissions"
                class="bg-primary/70 absolute inset-x-0 top-0 z-20 h-0.5 animate-pulse"
              />
              <!-- First load only; later loads keep the rows visible (see overlay below) -->
              <div v-if="!submissions && pending" class="flex items-center justify-center py-12">
                <Loader class="text-muted-foreground h-8 w-8 animate-spin" />
                <span class="text-muted-foreground ml-2">Loading submissions...</span>
              </div>

              <!-- Empty State -->
              <div v-else-if="!allTotal" class="flex flex-col items-center justify-center py-12">
                <Info class="text-muted-foreground mb-4 h-12 w-12" />
                <p class="text-foreground text-lg font-medium">No submissions found</p>
                <p class="text-muted-foreground text-sm">
                  Submissions will appear here once users submit the form
                </p>
              </div>

              <!-- Nothing matches the filters -->
              <div
                v-else-if="!matchingTotal"
                class="flex flex-col items-center justify-center gap-2 py-14 text-center"
              >
                <Search class="text-muted-foreground h-10 w-10 opacity-50" />
                <p class="text-lg font-medium">No submissions match</p>
                <p class="text-muted-foreground max-w-sm text-sm">
                  {{ allTotal.toLocaleString() }} submissions are hidden by your filters.
                </p>
                <Button variant="outline" size="sm" class="mt-2" @click="clearFilters">
                  Clear filters
                </Button>
              </div>

              <!-- Mobile: card list -->
              <ul v-else-if="isMobile" class="divide-y">
                <li v-for="submission in paginatedSubmissions" :key="submission.id" class="p-4">
                  <div class="flex items-start justify-between gap-3">
                    <NuxtLink
                      :to="`/forms/${form.id}/submissions/${submission.id}`"
                      class="min-w-0 flex-1"
                    >
                      <p class="truncate font-medium">{{ submitterName(submission) || "Guest" }}</p>
                      <p class="text-muted-foreground truncate text-xs">
                        {{
                          submission?.submitter?.email ||
                          submission?.metadata?.tokenData?.phoneNumber ||
                          "No account"
                        }}
                      </p>
                    </NuxtLink>
                    <div class="text-right">
                      <p class="font-semibold tabular-nums">
                        {{ formatCurrency(submission.totals?.amountPaid ?? 0) }}
                      </p>
                      <time
                        :datetime="submission.submittedAt"
                        class="text-muted-foreground text-xs"
                        >{{ relativeTime(submission.submittedAt) }}</time
                      >
                    </div>
                  </div>
                  <div class="mt-3 flex flex-wrap items-center gap-2">
                    <Badge variant="secondary" :class="getPaymentBadge(submission).class">
                      {{ getPaymentBadge(submission).label }}
                    </Badge>
                    <Badge
                      v-if="getCheckin(submission)?.checkedInAt"
                      variant="outline"
                      class="border-green-300 text-green-700"
                    >
                      <UserCheck class="mr-1 h-3 w-3" /> Checked in
                    </Badge>
                    <Badge v-if="submission.dispatch?.status" variant="outline" class="capitalize">
                      {{ submission.dispatch.status }}
                    </Badge>
                    <div class="ml-auto flex gap-1">
                      <Button
                        v-if="
                          submission.status === 'completed' && !getCheckin(submission)?.checkedInAt
                        "
                        size="sm"
                        variant="outline"
                        class="h-8 text-green-700"
                        :disabled="loading.checkingIn === submission.id"
                        @click="checkIn(submission)"
                      >
                        <UserCheck class="mr-1 h-3.5 w-3.5" /> Check in
                      </Button>
                      <Button
                        v-if="submission.storeResponses?.length > 0 && !submission.dispatch"
                        size="sm"
                        variant="outline"
                        class="h-8"
                        @click="openDispatchDialog(submission)"
                      >
                        <Truck class="mr-1 h-3.5 w-3.5" /> Dispatch
                      </Button>
                      <Button size="sm" variant="ghost" class="h-8" as-child>
                        <NuxtLink :to="`/forms/${form.id}/submissions/${submission.id}`">
                          <Eye class="h-4 w-4" />
                        </NuxtLink>
                      </Button>
                    </div>
                  </div>
                </li>
              </ul>

              <div v-else class="relative">
                <!-- Top scrollbar -->
                <div ref="topScrollRef" class="overflow-x-auto" @scroll="syncScroll('top')">
                  <div class="h-2 min-w-[1000px]"></div>
                </div>

                <!-- Main table scroll -->
                <div ref="mainScrollRef" class="overflow-x-auto" @scroll="syncScroll('main')">
                  <table class="w-full min-w-[1000px]">
                    <thead class="bg-muted/30 sticky top-0 z-10 border-b">
                      <tr>
                        <th class="w-10 px-2 py-3">
                          <input
                            type="checkbox"
                            :checked="allSelected"
                            @change="toggleSelectAll"
                            class="h-4 w-4 rounded border-gray-300"
                          />
                        </th>
                        <th class="min-w-[120px] px-4 py-3 text-left text-sm font-medium">
                          Submission ID
                        </th>
                        <th class="min-w-[150px] px-4 py-3 text-left text-sm font-medium">
                          Submitter
                        </th>
                        <th
                          class="min-w-[130px] px-4 py-3 text-left text-sm font-medium"
                          :aria-sort="
                            filters.sort === 'newest'
                              ? 'descending'
                              : filters.sort === 'oldest'
                                ? 'ascending'
                                : 'none'
                          "
                        >
                          <button
                            type="button"
                            class="hover:text-foreground inline-flex items-center gap-1"
                            @click="toggleSort('submitted')"
                          >
                            Submitted
                            <ArrowDown v-if="filters.sort === 'newest'" class="h-3.5 w-3.5" />
                            <ArrowUp v-else-if="filters.sort === 'oldest'" class="h-3.5 w-3.5" />
                            <ArrowUpDown v-else class="h-3.5 w-3.5 opacity-40" />
                          </button>
                        </th>
                        <th class="min-w-[80px] px-4 py-3 text-left text-sm font-medium">Status</th>
                        <th class="min-w-[130px] px-4 py-3 text-left text-sm font-medium">
                          Check-in
                        </th>
                        <!-- Dynamic form field headers -->
                        <th
                          v-for="field in formFields"
                          :key="field.id"
                          class="min-w-[120px] px-4 py-3 text-left text-sm font-medium"
                          :title="field.name"
                        >
                          {{ field.label }}
                        </th>
                        <th
                          class="min-w-[110px] px-4 py-3 text-left text-sm font-medium"
                          :aria-sort="
                            filters.sort === 'amount_desc'
                              ? 'descending'
                              : filters.sort === 'amount_asc'
                                ? 'ascending'
                                : 'none'
                          "
                        >
                          <button
                            type="button"
                            class="hover:text-foreground inline-flex items-center gap-1"
                            @click="toggleSort('amount')"
                          >
                            Amount
                            <ArrowDown v-if="filters.sort === 'amount_desc'" class="h-3.5 w-3.5" />
                            <ArrowUp
                              v-else-if="filters.sort === 'amount_asc'"
                              class="h-3.5 w-3.5"
                            />
                            <ArrowUpDown v-else class="h-3.5 w-3.5 opacity-40" />
                          </button>
                        </th>
                        <th class="min-w-[120px] px-4 py-3 text-left text-sm font-medium">
                          Payment Ref
                        </th>
                        <th class="min-w-[120px] px-4 py-3 text-left text-sm font-medium">
                          Store Items
                        </th>
                        <th class="min-w-[120px] px-4 py-3 text-left text-sm font-medium">
                          Dispatch Status
                        </th>
                        <th class="min-w-[130px] px-4 py-3 text-left text-sm font-medium">
                          Disbursement
                        </th>
                        <th class="min-w-[100px] px-4 py-3 text-left text-sm font-medium">Batch</th>
                        <th
                          class="bg-muted sticky right-0 min-w-[100px] px-4 py-3 text-right text-sm font-medium shadow-[-4px_0_8px_-2px_rgba(0,0,0,0.1)]"
                        >
                          Actions
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr
                        v-for="submission in paginatedSubmissions"
                        :key="submission.id"
                        class="hover:bg-muted/20 border-b transition-colors"
                      >
                        <td class="px-2 py-4">
                          <input
                            v-if="submission.storeResponses?.length > 0 && !submission.dispatch"
                            type="checkbox"
                            :checked="selectedSubmissions.has(submission.id)"
                            @change="toggleSelect(submission.id)"
                            class="h-4 w-4 rounded border-gray-300"
                          />
                        </td>
                        <td class="px-4 py-4">
                          <span class="text-primary text-sm font-medium" :title="submission.id">
                            {{ submission.id.slice(0, 8) }}...
                          </span>
                        </td>
                        <td class="px-4 py-4">
                          <div>
                            <p class="font-medium">
                              {{ submitterName(submission) || "Guest" }}
                            </p>
                            <p class="text-muted-foreground text-xs">
                              {{
                                submission?.submitter?.email ||
                                submission?.metadata?.tokenData?.phoneNumber ||
                                "No account"
                              }}
                            </p>
                          </div>
                        </td>
                        <td class="px-4 py-4">
                          <time
                            :datetime="submission.submittedAt"
                            :title="fullDate(submission.submittedAt)"
                            class="text-sm whitespace-nowrap"
                            >{{ relativeTime(submission.submittedAt) }}</time
                          >
                          <p
                            v-if="submission.completedAt"
                            class="text-muted-foreground text-xs whitespace-nowrap"
                            :title="fullDate(submission.completedAt)"
                          >
                            Paid {{ relativeTime(submission.completedAt) }}
                          </p>
                        </td>
                        <td class="px-4 py-4">
                          <Badge variant="secondary" :class="getPaymentBadge(submission).class">
                            {{ getPaymentBadge(submission).label }}
                          </Badge>
                        </td>
                        <td class="px-4 py-4">
                          <template v-if="getCheckin(submission)?.checkedInAt">
                            <Badge
                              variant="outline"
                              class="border-green-300 text-green-700"
                              :title="new Date(getCheckin(submission).checkedInAt).toLocaleString()"
                            >
                              <UserCheck class="mr-1 h-3 w-3" />
                              {{
                                new Date(getCheckin(submission).checkedInAt).toLocaleTimeString(
                                  [],
                                  { hour: "2-digit", minute: "2-digit" },
                                )
                              }}
                            </Badge>
                            <span
                              v-if="getCheckin(submission).distanceKm != null"
                              class="text-muted-foreground mt-1 block text-xs"
                            >
                              {{ getCheckin(submission).distanceKm }} km
                              <span v-if="getCheckin(submission).distanceSource === 'participant'">
                                (self-reported)
                              </span>
                            </span>
                            <span
                              v-else-if="getCheckin(submission).distanceSmsSentAt"
                              class="text-muted-foreground mt-1 block text-xs"
                            >
                              Distance SMS sent
                            </span>
                          </template>
                          <span
                            v-else-if="getCheckin(submission)?.passSmsSentAt"
                            class="text-muted-foreground text-xs"
                          >
                            Pass SMS sent
                          </span>
                          <span v-else class="text-muted-foreground text-sm">-</span>
                        </td>
                        <!-- Dynamic form field values -->
                        <td
                          v-for="field in formFields"
                          :key="field.id"
                          class="px-4 py-4 text-sm"
                          :title="getFieldValue(submission, field.id)"
                        >
                          <span class="text-muted-foreground">
                            {{ formatFieldValue(getFieldValue(submission, field.id), field.type) }}
                          </span>
                        </td>
                        <td class="px-4 py-4">
                          <span class="font-medium">
                            {{ formatCurrency(submission.totals?.amountPaid ?? 0) }}
                          </span>
                          <span
                            v-if="(submission.totals?.balance ?? 0) > 0"
                            class="text-muted-foreground block text-xs"
                          >
                            of {{ formatCurrency(submission.totals.total) }}
                          </span>
                        </td>
                        <td class="px-4 py-4">
                          <span
                            v-if="submission.payments?.[0]?.payment?.referenceCode"
                            class="font-mono text-sm"
                          >
                            {{ submission.payments[0].payment.referenceCode }}
                          </span>
                          <span v-else class="text-muted-foreground text-sm">-</span>
                        </td>
                        <td class="px-4 py-4">
                          <div v-if="submission.storeResponses?.length > 0" class="space-y-1">
                            <div
                              v-for="item in submission.storeResponses.slice(0, 2)"
                              :key="item.item?.name || 'item'"
                              class="text-sm"
                            >
                              <span class="font-medium">{{ item.item?.name || "Item" }}</span>
                              <span class="text-muted-foreground">
                                ({{ item.quantity || 0 }}x)</span
                              >
                            </div>
                            <span
                              v-if="submission.storeResponses.length > 2"
                              class="text-muted-foreground text-xs"
                            >
                              +{{ submission.storeResponses.length - 2 }} more
                            </span>
                          </div>
                          <span v-else class="text-muted-foreground text-sm">No items</span>
                        </td>
                        <td class="px-4 py-4">
                          <template v-if="submission.storeResponses?.length > 0">
                            <Badge
                              v-if="getDispatchBadge(submission)"
                              :variant="getDispatchBadge(submission).variant"
                              :class="getDispatchBadge(submission).class"
                            >
                              {{ getDispatchBadge(submission).label }}
                            </Badge>
                            <span
                              v-if="submission.dispatch?.dispatchedAt"
                              class="text-muted-foreground mt-1 block text-xs"
                            >
                              {{ new Date(submission.dispatch.dispatchedAt).toLocaleDateString() }}
                            </span>
                          </template>
                          <span v-else class="text-muted-foreground text-sm">-</span>
                        </td>
                        <td class="px-4 py-4">
                          <template v-if="getDisbursementBadge(submission)">
                            <Badge
                              variant="outline"
                              :class="getDisbursementBadge(submission).class"
                            >
                              {{ getDisbursementBadge(submission).label }}
                            </Badge>
                            <span
                              v-if="getLatestDisbursement(submission)?.destination"
                              class="text-muted-foreground mt-1 block font-mono text-xs"
                              :title="getLatestDisbursement(submission)?.resultDesc || ''"
                            >
                              {{ getLatestDisbursement(submission)?.destination }}
                            </span>
                          </template>
                          <span v-else class="text-muted-foreground text-sm">-</span>
                        </td>
                        <td class="px-4 py-4 text-sm">
                          <template v-if="submission.dispatch?.batchId">
                            <Badge variant="secondary" class="text-xs">
                              {{
                                batches.find((b) => b.id === submission.dispatch.batchId)?.name ||
                                "Batch"
                              }}
                            </Badge>
                          </template>
                          <span v-else class="text-muted-foreground">-</span>
                        </td>
                        <td
                          class="bg-background sticky right-0 px-4 py-4 text-right shadow-[-4px_0_8px_-2px_rgba(0,0,0,0.1)]"
                        >
                          <div class="flex items-center justify-end gap-2">
                            <NuxtLink
                              :to="`/forms/${form.id}/submissions/${submission.id}`"
                              as-child
                            >
                              <Button size="sm" variant="ghost" class="h-8 w-8 p-0" title="View">
                                <Eye class="h-4 w-4" />
                              </Button>
                            </NuxtLink>

                            <Button
                              v-if="submission.storeResponses?.length > 0 && !submission.dispatch"
                              size="sm"
                              variant="ghost"
                              class="h-8 px-2 text-blue-600 hover:bg-blue-50 hover:text-blue-700"
                              title="Dispatch"
                              @click="openDispatchDialog(submission)"
                            >
                              <Truck class="h-4 w-4" />
                            </Button>

                            <Button
                              v-if="submission.dispatch?.status === 'dispatched'"
                              size="sm"
                              variant="ghost"
                              class="h-8 px-2 text-green-600 hover:bg-green-50 hover:text-green-700"
                              title="Mark Delivered"
                              @click="openDeliverDialog(submission)"
                            >
                              <PackageCheck class="h-4 w-4" />
                            </Button>

                            <Button
                              v-if="
                                submission.status === 'completed' &&
                                !getCheckin(submission)?.checkedInAt
                              "
                              size="sm"
                              variant="ghost"
                              class="h-8 px-2 text-green-600 hover:bg-green-50 hover:text-green-700"
                              title="Check In"
                              :disabled="loading.checkingIn === submission.id"
                              @click="checkIn(submission)"
                            >
                              <Loader
                                v-if="loading.checkingIn === submission.id"
                                class="h-4 w-4 animate-spin"
                              />
                              <UserCheck v-else class="h-4 w-4" />
                            </Button>

                            <template v-if="getCheckin(submission)?.checkedInAt">
                              <Button
                                size="sm"
                                variant="ghost"
                                class="h-8 px-2 text-indigo-600 hover:bg-indigo-50 hover:text-indigo-700"
                                title="Record Distance"
                                @click="openDistanceDialog(submission)"
                              >
                                <Footprints class="h-4 w-4" />
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                class="text-muted-foreground h-8 px-2"
                                title="Undo Check-in"
                                :disabled="loading.checkingIn === submission.id"
                                @click="undoCheckIn(submission)"
                              >
                                <Undo2 class="h-4 w-4" />
                              </Button>
                            </template>

                            <Button
                              v-if="canRetryDisbursement(submission)"
                              size="sm"
                              variant="ghost"
                              class="h-8 px-2 text-amber-600 hover:bg-amber-50 hover:text-amber-700"
                              title="Retry Disbursement"
                              :disabled="loading.retryingDisbursement === submission.id"
                              @click="retryDisbursement(submission)"
                            >
                              <Loader
                                v-if="loading.retryingDisbursement === submission.id"
                                class="h-4 w-4 animate-spin"
                              />
                              <Banknote v-else class="h-4 w-4" />
                            </Button>

                            <NuxtLink :to="`/submission/${submission.id}/stop-tat`" as-child>
                              <Button
                                size="sm"
                                variant="ghost"
                                class="h-8 w-8 p-0"
                                title="Stop TAT"
                              >
                                <OctagonMinus class="h-4 w-4" />
                              </Button>
                            </NuxtLink>

                            <Button size="sm" variant="ghost" class="h-8 w-8 p-0" title="Edit">
                              <Edit class="h-4 w-4" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <!-- Bottom scrollbar -->
                <div ref="bottomScrollRef" class="overflow-x-auto" @scroll="syncScroll('bottom')">
                  <div class="h-2 min-w-[1000px]"></div>
                </div>
              </div>

              <!-- Pagination -->
              <nav
                v-if="matchingTotal"
                class="flex flex-col items-center justify-between gap-3 border-t px-4 py-3 sm:flex-row"
                aria-label="Pagination"
              >
                <div class="text-muted-foreground flex items-center gap-3 text-sm">
                  <span>
                    <span class="text-foreground font-medium tabular-nums"
                      >{{ ((meta.page - 1) * meta.pageSize + 1).toLocaleString() }}–{{
                        Math.min(meta.page * meta.pageSize, matchingTotal).toLocaleString()
                      }}</span
                    >
                    of {{ matchingTotal.toLocaleString() }}
                  </span>
                  <Select v-model="itemsPerPage">
                    <SelectTrigger class="h-8 w-[110px]" aria-label="Rows per page">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem v-for="n in PAGE_SIZES" :key="n" :value="n"
                        >{{ n }} / page</SelectItem
                      >
                    </SelectContent>
                  </Select>
                </div>

                <div class="flex items-center gap-1">
                  <Button
                    variant="outline"
                    size="sm"
                    class="h-8"
                    :disabled="currentPage <= 1"
                    aria-label="Previous page"
                    @click="goToPage(currentPage - 1)"
                  >
                    <ChevronLeft class="h-4 w-4" />
                    <span class="ml-1 hidden sm:inline">Previous</span>
                  </Button>
                  <template v-for="(item, i) in pageItems" :key="i">
                    <span v-if="item === 'gap'" class="text-muted-foreground px-1.5">…</span>
                    <Button
                      v-else
                      :variant="currentPage === item ? 'default' : 'ghost'"
                      size="sm"
                      class="h-8 min-w-8 px-2 tabular-nums"
                      :aria-current="currentPage === item ? 'page' : undefined"
                      @click="goToPage(item)"
                    >
                      {{ item }}
                    </Button>
                  </template>
                  <Button
                    variant="outline"
                    size="sm"
                    class="h-8"
                    :disabled="currentPage >= totalPages"
                    aria-label="Next page"
                    @click="goToPage(currentPage + 1)"
                  >
                    <span class="mr-1 hidden sm:inline">Next</span>
                    <ChevronRight class="h-4 w-4" />
                  </Button>
                </div>
              </nav>
            </Card>
          </TabsContent>

          <TabsContent value="batches" class="mt-6">
            <div v-if="!batches.length" class="flex flex-col items-center justify-center py-12">
              <Package class="text-muted-foreground mb-4 h-12 w-12" />
              <p class="text-foreground text-lg font-medium">No batches yet</p>
              <p class="text-muted-foreground text-sm">
                Select submissions with products and click "Create Batch" to get started
              </p>
            </div>

            <div v-else class="space-y-4">
              <Card v-for="batch in batches" :key="batch.id" class="p-4">
                <div class="flex items-start justify-between">
                  <div>
                    <div class="flex items-center gap-2">
                      <h3 class="text-lg font-semibold">{{ batch.name }}</h3>
                      <Badge
                        :variant="batch.status === 'open' ? 'outline' : 'default'"
                        :class="{
                          'border-yellow-300 text-yellow-700': batch.status === 'open',
                          'bg-blue-100 text-blue-800': batch.status === 'dispatched',
                          'bg-green-100 text-green-800': batch.status === 'delivered',
                        }"
                      >
                        {{ batch.status }}
                      </Badge>
                    </div>
                    <p class="text-muted-foreground mt-1 text-sm">
                      {{ batch.dispatches?.length || 0 }} submissions
                    </p>
                    <div v-if="batch.dispatchedBy" class="text-muted-foreground mt-1 text-sm">
                      Dispatched by {{ batch.dispatchedBy }}
                      <span v-if="batch.dispatchedAt">
                        on {{ new Date(batch.dispatchedAt).toLocaleDateString() }}
                      </span>
                    </div>
                    <div v-if="batch.notes" class="text-muted-foreground mt-1 text-sm">
                      Notes: {{ batch.notes }}
                    </div>
                  </div>
                  <div class="flex items-center gap-2">
                    <Button
                      v-if="batch.status === 'open'"
                      size="sm"
                      class="gap-2"
                      @click="openBatchDispatchDialog(batch)"
                    >
                      <Truck class="h-4 w-4" />
                      Dispatch All
                    </Button>
                    <Button
                      v-if="batch.status === 'dispatched'"
                      size="sm"
                      class="gap-2 bg-green-600 hover:bg-green-700"
                      @click="openBatchDeliverDialog(batch)"
                    >
                      <PackageCheck class="h-4 w-4" />
                      Mark Delivered
                    </Button>
                  </div>
                </div>

                <!-- Batch items -->
                <div v-if="batch.dispatches?.length" class="mt-4">
                  <div class="grid grid-cols-1 gap-2 md:grid-cols-2 lg:grid-cols-3">
                    <div
                      v-for="d in batch.dispatches"
                      :key="d.id"
                      class="bg-muted/30 flex items-center justify-between rounded p-2 text-sm"
                    >
                      <div>
                        <p class="font-medium">{{ d.submission?.submitter?.name || "N/A" }}</p>
                        <p class="text-muted-foreground text-xs">
                          {{ d.submission?.storeResponses?.length || 0 }} item(s)
                        </p>
                      </div>
                      <Badge
                        :variant="d.status === 'pending' ? 'outline' : 'default'"
                        :class="{
                          'border-yellow-300 text-yellow-700': d.status === 'pending',
                          'bg-blue-100 text-blue-800': d.status === 'dispatched',
                          'bg-green-100 text-green-800': d.status === 'delivered',
                        }"
                        class="text-xs"
                      >
                        {{ d.status }}
                      </Badge>
                    </div>
                  </div>
                </div>
              </Card>
            </div>
          </TabsContent>
        </Tabs>
      </Card>

      <!-- Dispatch Dialog -->
      <AlertDialog v-model:open="dispatchDialogOpen">
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle class="flex items-center gap-2">
              <Truck class="h-5 w-5" />
              Dispatch Submission
            </AlertDialogTitle>
            <AlertDialogDescription>
              Set the dispatch details for this submission.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div class="space-y-4 py-4">
            <div class="space-y-2">
              <Label>Dispatched By</Label>
              <Input v-model="dispatchForm.dispatchedBy" placeholder="Name of person dispatching" />
            </div>
            <div class="space-y-2">
              <Label>Dispatch Date</Label>
              <Input v-model="dispatchForm.dispatchDate" type="date" />
            </div>
            <div class="space-y-2">
              <Label>Notes (optional)</Label>
              <Input v-model="dispatchForm.notes" placeholder="Any notes" />
            </div>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction @click="submitDispatch" :disabled="loading.dispatching">
              <Loader v-if="loading.dispatching" class="mr-2 h-4 w-4 animate-spin" />
              Dispatch
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <!-- QR Scanner -->
      <CheckinQrScanDialog
        v-model:open="scanDialogOpen"
        :form-id="String(route.params.id)"
        @checked-in="onScanCheckedIn"
      />

      <!-- SMS Dialog -->
      <AlertDialog v-model:open="smsDialogOpen">
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle class="flex items-center gap-2">
              <MessageSquare class="h-5 w-5" />
              {{ smsForm.kind === "pass" ? "Send check-in QR passes" : "Ask for distance covered" }}
            </AlertDialogTitle>
            <AlertDialogDescription>
              <template v-if="smsForm.kind === 'pass'">
                Each paid participant gets an SMS with a link to their personal QR pass, sent to the
                number they paid with.
              </template>
              <template v-else>
                Each checked-in participant gets an SMS with a link to submit the distance they
                covered, sent to the number they paid with.
              </template>
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div v-if="!smsResult" class="space-y-4 py-2">
            <label class="flex items-center justify-between gap-4 text-sm">
              <span>Also resend to people who already got this SMS</span>
              <Switch v-model="smsForm.resend" />
            </label>
            <p class="text-sm">
              This will send <strong>{{ smsRecipientCount }}</strong> SMS.
            </p>
          </div>

          <div v-else class="space-y-3 py-2 text-sm">
            <p>
              Sent <strong>{{ smsResult.sent }}</strong> of {{ smsResult.total }}.
            </p>
            <div v-if="smsResult.noPhone.length">
              <p class="font-medium text-amber-700">
                No phone number found ({{ smsResult.noPhone.length }}):
              </p>
              <p class="text-muted-foreground">
                {{ smsResult.noPhone.map((r) => r.name).join(", ") }}
              </p>
            </div>
            <div v-if="smsResult.failed.length">
              <p class="font-medium text-red-700">Failed ({{ smsResult.failed.length }}):</p>
              <p class="text-muted-foreground">
                {{ smsResult.failed.map((r) => `${r.name} (${r.error})`).join(", ") }}
              </p>
            </div>
          </div>

          <AlertDialogFooter>
            <AlertDialogCancel>{{ smsResult ? "Close" : "Cancel" }}</AlertDialogCancel>
            <AlertDialogAction
              v-if="!smsResult"
              @click.prevent="sendSms"
              :disabled="loading.sendingSms || smsRecipientCount === 0"
            >
              <Loader v-if="loading.sendingSms" class="mr-2 h-4 w-4 animate-spin" />
              Send {{ smsRecipientCount }} SMS
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <!-- Distance Dialog -->
      <AlertDialog v-model:open="distanceDialogOpen">
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle class="flex items-center gap-2">
              <Footprints class="h-5 w-5" />
              Record Distance
            </AlertDialogTitle>
            <AlertDialogDescription>
              Distance covered by
              {{ distanceForm.submission?.submitter?.name || "this participant" }}. Leave empty to
              clear it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div class="space-y-4 py-4">
            <div class="space-y-2">
              <Label>Distance (km)</Label>
              <Input
                v-model="distanceForm.distanceKm"
                type="number"
                inputmode="decimal"
                min="0"
                step="0.01"
                placeholder="e.g. 21.1"
                @keyup.enter="submitDistance"
              />
            </div>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction @click.prevent="submitDistance" :disabled="loading.savingDistance">
              <Loader v-if="loading.savingDistance" class="mr-2 h-4 w-4 animate-spin" />
              Save
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <!-- Deliver Dialog -->
      <AlertDialog v-model:open="deliverDialogOpen">
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle class="flex items-center gap-2">
              <PackageCheck class="h-5 w-5" />
              Mark as Delivered
            </AlertDialogTitle>
            <AlertDialogDescription>
              Set the delivery date. The user will be notified.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div class="space-y-4 py-4">
            <div class="space-y-2">
              <Label>Delivery Date</Label>
              <Input v-model="deliverForm.deliveryDate" type="date" />
            </div>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction @click="submitDeliver" :disabled="loading.delivering">
              <Loader v-if="loading.delivering" class="mr-2 h-4 w-4 animate-spin" />
              Mark Delivered
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <!-- Create Batch Dialog -->
      <AlertDialog v-model:open="batchDialogOpen">
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle class="flex items-center gap-2">
              <Package class="h-5 w-5" />
              Create Dispatch Batch
            </AlertDialogTitle>
            <AlertDialogDescription>
              Group {{ selectedSubmissions.size }} selected submission(s) into a batch for dispatch.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div class="space-y-4 py-4">
            <div class="space-y-2">
              <Label>Batch Name</Label>
              <Input v-model="batchForm.name" placeholder="e.g. Batch 1 - Jan 2026" />
            </div>
            <div class="space-y-2">
              <Label>Notes (optional)</Label>
              <Input v-model="batchForm.notes" placeholder="Any notes" />
            </div>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction @click="createBatch"> Create Batch </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <!-- Batch Dispatch Dialog -->
      <AlertDialog v-model:open="batchDispatchDialogOpen">
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle class="flex items-center gap-2">
              <Truck class="h-5 w-5" />
              Dispatch Batch
            </AlertDialogTitle>
            <AlertDialogDescription>
              Mark all submissions in this batch as dispatched. All users will be notified.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div class="space-y-4 py-4">
            <div class="space-y-2">
              <Label>Dispatched By</Label>
              <Input
                v-model="batchDispatchForm.dispatchedBy"
                placeholder="Name of person dispatching"
              />
            </div>
            <div class="space-y-2">
              <Label>Dispatch Date</Label>
              <Input v-model="batchDispatchForm.dispatchDate" type="date" />
            </div>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction @click="submitBatchDispatch"> Dispatch All </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <!-- Batch Deliver Dialog -->
      <AlertDialog v-model:open="batchDeliverDialogOpen">
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle class="flex items-center gap-2">
              <PackageCheck class="h-5 w-5" />
              Deliver Batch
            </AlertDialogTitle>
            <AlertDialogDescription>
              Mark all submissions in this batch as delivered. All users will be notified with a
              confirmation link.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div class="space-y-4 py-4">
            <div class="space-y-2">
              <Label>Delivery Date</Label>
              <Input v-model="batchDeliverForm.deliveryDate" type="date" />
            </div>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction @click="submitBatchDeliver"> Mark All Delivered </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  </div>
</template>
