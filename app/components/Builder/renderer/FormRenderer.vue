<script setup lang="ts">
  import {
    ArrowLeft,
    ArrowRight,
    Check,
    Loader2,
    CreditCard,
    Package,
    FileText,
    History,
  } from "lucide-vue-next";
  import { ref, reactive, computed, nextTick, watch } from "vue";
  import { toast } from "vue-sonner";
  import type { FormField, FormSchema } from "~~/shared/types";
  import { validateFormField } from "~~/shared/utils/form-validation";

  const props = defineProps<{
    form: FormSchema;
    loading: boolean;
    /** Save in-progress answers in this browser so they survive a refresh. Off in the builder preview. */
    saveDraft?: boolean;
  }>();

  const emit = defineEmits<{
    submit: [
      data: {
        schema: FormSchema;
        formData: Record<string, any>;
        paymentData: { phoneNumber: string };
        selectedProducts: Record<string, { quantity: number; storeId: string }>;
      },
    ];
  }>();

  const currentStep = ref(1);
  const formData = reactive<Record<string, any>>({});
  const selectedProducts = reactive<Record<string, { quantity: number; storeId: string }>>({});
  const phoneNumber = ref("");
  const root = ref<HTMLElement | null>(null);

  // Errors only show for a page once the user has tried to leave it, then update live as they type.
  const revealedPages = reactive(new Set<number>());
  const uploadsInFlight = ref(0);
  const productsTouched = ref(false);
  const phoneTouched = ref(false);

  const hasProducts = computed(() => (props.form.stores?.length ?? 0) > 0);
  const { grandTotal } = useFormTotal(
    () => props.form,
    () => selectedProducts,
  );
  const hasPrice = computed(() => grandTotal.value > 0);

  const steps = computed(() => {
    const s: { id: number; label: string; icon: any }[] = [];
    let n = 1;
    for (const page of props.form.pages) {
      s.push({ id: n++, label: page.title || `Page ${n - 1}`, icon: FileText });
    }
    if (hasProducts.value) {
      s.push({ id: n++, label: "Products", icon: Package });
    }
    s.push({ id: n++, label: "Review", icon: FileText });
    return s;
  });

  const maxStep = computed(() => steps.value.length);
  const progressPercent = computed(() => ((currentStep.value - 1) / (maxStep.value - 1)) * 100);
  const currentLabel = computed(
    () => steps.value.find((s) => s.id === currentStep.value)?.label ?? "",
  );

  // Which step type are we on
  const isPageStep = computed(() => currentStep.value <= props.form.pages.length);
  const isProductStep = computed(
    () => hasProducts.value && currentStep.value === props.form.pages.length + 1,
  );
  const isReviewStep = computed(() => currentStep.value === maxStep.value);

  const isProductStepIndex = computed(() => (hasProducts.value ? props.form.pages.length + 1 : 0));
  const currentPageIndex = computed(() => currentStep.value - 1);
  const currentPage = computed(() => props.form.pages[currentPageIndex.value]);

  const fieldError = (pageIndex: number, field: FormField) =>
    revealedPages.has(pageIndex) ? validateFormField(field, formData[field.id]) : null;

  const invalidFields = (pageIndex: number) =>
    (props.form.pages[pageIndex]?.fields ?? []).filter(
      (field) => validateFormField(field, formData[field.id]) !== null,
    );

  const currentPageErrorCount = computed(() =>
    revealedPages.has(currentPageIndex.value) ? invalidFields(currentPageIndex.value).length : 0,
  );

  const needsProducts = computed(
    () =>
      hasProducts.value && props.form.requireMerch && Object.keys(selectedProducts).length === 0,
  );
  const productsError = computed(() =>
    productsTouched.value && needsProducts.value ? "Select at least one product to continue" : null,
  );

  const phoneValid = computed(() => /^(?:254|\+254|0)?[17]\d{8}$/.test(phoneNumber.value.trim()));
  const phoneError = computed(() => {
    if (!phoneTouched.value || !hasPrice.value || phoneValid.value) return null;
    return phoneNumber.value.trim()
      ? "Enter a valid M-Pesa number, e.g. 0712345678"
      : "Enter the M-Pesa number to pay with";
  });

  const focusField = async (fieldId: string) => {
    await nextTick();
    const el = document.getElementById(`field-${fieldId}`);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.querySelector<HTMLElement>("input:not([type=hidden]), textarea, button, [tabindex]")?.focus({
      preventScroll: true,
    });
  };

  /** Reveals errors on a page and focuses the first problem. Returns true when the page is complete. */
  const checkPage = (pageIndex: number) => {
    const invalid = invalidFields(pageIndex);
    if (!invalid.length) return true;
    revealedPages.add(pageIndex);
    toast.error(
      invalid.length === 1
        ? "Please complete the highlighted field"
        : `Please complete the ${invalid.length} highlighted fields`,
    );
    focusField(invalid[0]!.id);
    return false;
  };

  watch(currentStep, async () => {
    await nextTick();
    root.value?.scrollIntoView({ behavior: "smooth", block: "start" });
  });

  const next = () => {
    if (isPageStep.value) {
      if (uploadsInFlight.value > 0) {
        toast.info("Please wait for your file to finish uploading");
        return;
      }
      if (!checkPage(currentPageIndex.value)) return;
    }
    if (isProductStep.value && needsProducts.value) {
      productsTouched.value = true;
      toast.error("Select at least one product to continue");
      return;
    }
    if (currentStep.value < maxStep.value) currentStep.value++;
  };

  const prev = () => {
    if (currentStep.value > 1) currentStep.value--;
  };

  const goToStep = (step: number) => {
    if (step < currentStep.value) currentStep.value = step;
  };

  // Pressing Enter in a single-line input moves on, like a native form.
  const onEnter = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement;
    if (target.tagName !== "INPUT" || (target as HTMLInputElement).type === "file") return;
    e.preventDefault();
    handleAction();
  };

  const nextLabel = computed(() => {
    if (isReviewStep.value) {
      if (hasPrice.value) return `Pay KES ${grandTotal.value.toLocaleString()}`;
      return "Submit";
    }
    if (isProductStep.value) return "Review";
    if (currentPageIndex.value < props.form.pages.length - 1) return "Continue";
    if (hasProducts.value) return "Select Products";
    return "Review";
  });

  const handleSubmit = () => {
    if (props.loading) return;
    // Safety net: every page must be complete, even if the user jumped around.
    const badPage = props.form.pages.findIndex((_, i) => invalidFields(i).length > 0);
    if (badPage !== -1) {
      currentStep.value = badPage + 1;
      checkPage(badPage);
      return;
    }
    if (needsProducts.value && isProductStepIndex.value) {
      productsTouched.value = true;
      currentStep.value = isProductStepIndex.value;
      toast.error("Select at least one product to continue");
      return;
    }
    if (hasPrice.value && !phoneValid.value) {
      phoneTouched.value = true;
      toast.error("Enter a valid M-Pesa phone number");
      focusField("payment-phone");
      return;
    }
    emit("submit", {
      schema: props.form,
      formData: { ...formData },
      selectedProducts: { ...selectedProducts },
      paymentData: { phoneNumber: phoneNumber.value },
    });
  };

  const handleAction = () => {
    if (isReviewStep.value) {
      handleSubmit();
    } else {
      next();
    }
  };

  const { restored: draftRestored, startOver } = useFormDraft(
    () => (props.saveDraft && props.form.id ? formDraftKey(props.form.id) : undefined),
    {
      formData,
      selectedProducts,
      phoneNumber,
      currentStep,
      fieldIds: () => new Set(props.form.pages.flatMap((p) => p.fields.map((f) => f.id))),
      maxStep: () => maxStep.value,
    },
  );

  const handleStartOver = () => {
    startOver();
    revealedPages.clear();
    productsTouched.value = false;
    phoneTouched.value = false;
  };

  const syncProducts = (val: Record<string, { quantity: number; storeId: string }>) => {
    for (const k of Object.keys(selectedProducts)) {
      if (!(k in val)) delete selectedProducts[k];
    }
    Object.assign(selectedProducts, val);
  };
</script>

<template>
  <div ref="root" class="bg-background flex min-h-screen flex-col">
    <!-- Top bar with progress -->
    <header
      class="bg-background/95 supports-[backdrop-filter]:bg-background/60 sticky top-0 z-50 border-b backdrop-blur"
    >
      <div class="mx-auto flex h-14 max-w-3xl items-center justify-between px-6">
        <div>
          <h1 class="max-w-[200px] truncate text-sm font-semibold">
            {{ form.title }}
          </h1>
          <p class="text-muted-foreground text-xs">Step {{ currentStep }} of {{ maxStep }}</p>
        </div>
        <Badge variant="outline" class="text-xs">{{ currentLabel }}</Badge>
      </div>
      <div class="bg-muted h-1">
        <div
          class="bg-primary h-full transition-all duration-500 ease-out"
          :style="{ width: `${progressPercent}%` }"
        />
      </div>
    </header>

    <!-- Step indicators -->
    <div class="mx-auto max-w-3xl px-6 pt-6">
      <div class="flex flex-wrap items-center justify-center gap-1.5">
        <template v-for="(step, index) in steps" :key="step.id">
          <button
            type="button"
            @click="goToStep(step.id)"
            :disabled="step.id > currentStep"
            :aria-current="step.id === currentStep ? 'step' : undefined"
            class="flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs transition-colors"
            :class="[
              step.id === currentStep
                ? 'bg-primary text-primary-foreground font-medium'
                : step.id < currentStep
                  ? 'bg-primary/10 text-primary hover:bg-primary/20 cursor-pointer'
                  : 'text-muted-foreground',
            ]"
          >
            <span
              class="flex h-5 w-5 items-center justify-center rounded-full border text-[10px] font-medium"
              :class="[
                step.id === currentStep
                  ? 'border-primary-foreground/30 bg-primary-foreground/20'
                  : step.id < currentStep
                    ? 'border-primary/30 bg-primary/10'
                    : 'border-muted-foreground/30',
              ]"
            >
              <Check v-if="step.id < currentStep" class="h-2.5 w-2.5" />
              <span v-else>{{ step.id }}</span>
            </span>
            <span class="hidden sm:inline">{{ step.label }}</span>
          </button>
          <div
            v-if="index < steps.length - 1"
            class="h-px w-6"
            :class="[step.id < currentStep ? 'bg-primary/30' : 'bg-border']"
          />
        </template>
      </div>
    </div>

    <!-- Content -->
    <main class="mx-auto w-full max-w-3xl flex-1 px-4 py-8 sm:px-6">
      <div
        v-if="draftRestored"
        class="bg-muted/50 mb-6 flex flex-wrap items-center gap-3 rounded-lg border p-3 text-sm"
        role="status"
      >
        <History class="text-muted-foreground h-4 w-4 shrink-0" />
        <span class="flex-1">We restored the answers you entered last time.</span>
        <Button type="button" variant="ghost" size="sm" class="h-8" @click="handleStartOver">
          Start over
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          class="h-8"
          aria-label="Dismiss"
          @click="draftRestored = false"
        >
          Dismiss
        </Button>
      </div>
      <section v-if="currentStep === 1" class="mb-8 border-b pb-8">
        <h2 class="text-2xl font-semibold tracking-tight sm:text-3xl">{{ form.title }}</h2>
        <FormsDescription
          v-if="form.description"
          :content="form.description"
          class="mt-4 max-w-prose"
        />
      </section>
      <Transition
        mode="out-in"
        enter-active-class="transition-all duration-300 ease-out"
        enter-from-class="opacity-0 translate-x-4"
        enter-to-class="opacity-100 translate-x-0"
        leave-active-class="transition-all duration-200 ease-in"
        leave-from-class="opacity-100 translate-x-0"
        leave-to-class="opacity-0 -translate-x-4"
      >
        <!-- Form page -->
        <div
          v-if="isPageStep && currentPage"
          :key="currentStep"
          class="space-y-6"
          @keydown.enter="onEnter"
        >
          <div class="space-y-1 text-center">
            <h2 class="text-xl font-bold">{{ currentPage.title }}</h2>
            <FormsDescription
              v-if="currentPage.description"
              :content="currentPage.description"
              class="mx-auto max-w-prose text-center [&_div]:text-center"
            />
          </div>
          <div class="space-y-5">
            <BuilderRendererField
              v-for="field in currentPage.fields"
              :key="field.id"
              :field="field"
              :model-value="formData[field.id]"
              :error="fieldError(currentPageIndex, field)"
              @update:model-value="formData[field.id] = $event"
              @uploading="uploadsInFlight += $event ? 1 : -1"
            />
            <p
              v-if="!currentPage.fields.length"
              class="text-muted-foreground py-8 text-center text-sm"
            >
              This page has no fields
            </p>
          </div>
        </div>

        <!-- Products -->
        <div v-else-if="isProductStep" :key="'products'" class="space-y-6">
          <div class="space-y-1 text-center">
            <Badge variant="outline" class="text-[10px]">Products</Badge>
            <h2 class="text-xl font-bold">Select Products</h2>
            <p class="text-muted-foreground text-sm">
              {{
                form.requireMerch
                  ? "Choose at least one item to continue"
                  : "Choose items from available stores (optional)"
              }}
            </p>
          </div>
          <p
            v-if="productsError"
            role="alert"
            class="border-destructive/40 bg-destructive/5 text-destructive rounded-lg border p-3 text-center text-sm font-medium"
          >
            {{ productsError }}
          </p>
          <BuilderRendererProducts
            :stores="form.stores ?? []"
            :selected="selectedProducts"
            @update:selected="syncProducts"
          />
        </div>

        <!-- Review -->
        <div v-else-if="isReviewStep" :key="'review'" class="space-y-6">
          <div class="space-y-1 text-center">
            <Badge variant="outline" class="text-[10px]">Review</Badge>
            <h2 class="text-xl font-bold">Review & Submit</h2>
            <p class="text-muted-foreground text-sm">Check your details before submitting</p>
          </div>
          <BuilderRendererReview
            :form="form"
            :form-data="formData"
            :selected-products="selectedProducts"
            :phone-number="phoneNumber"
            :phone-error="phoneError"
            :is-submitting="loading"
            @update:phone-number="phoneNumber = $event"
            @submit="handleSubmit"
            @edit-page="goToStep($event + 1)"
            @edit-products="goToStep(isProductStepIndex)"
          />
        </div>
      </Transition>
    </main>

    <!-- Bottom nav -->
    <footer
      class="bg-background/95 supports-[backdrop-filter]:bg-background/60 sticky bottom-0 border-t backdrop-blur"
    >
      <div class="mx-auto flex max-w-3xl items-center justify-between gap-3 px-6 py-4">
        <Button
          type="button"
          variant="ghost"
          @click="prev"
          :class="currentStep === 1 ? 'invisible' : ''"
        >
          <ArrowLeft class="mr-2 h-4 w-4" />
          Back
        </Button>

        <p
          v-if="isPageStep && currentPageErrorCount"
          class="text-destructive hidden text-xs font-medium sm:block"
          aria-live="polite"
        >
          {{ currentPageErrorCount }} field{{ currentPageErrorCount === 1 ? "" : "s" }} still need{{
            currentPageErrorCount === 1 ? "s" : ""
          }}
          attention
        </p>

        <Button type="button" @click="handleAction" :disabled="loading || uploadsInFlight > 0">
          <Loader2 v-if="loading" class="mr-2 h-4 w-4 animate-spin" />
          {{ nextLabel }}
          <ArrowRight v-if="!loading && !isReviewStep" class="ml-2 h-4 w-4" />
          <CreditCard v-if="!loading && isReviewStep && hasPrice" class="ml-2 h-4 w-4" />
        </Button>
      </div>
    </footer>
  </div>
</template>
