import { watchDebounced } from "@vueuse/core";
import { onMounted, ref, type Ref } from "vue";

const DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const DRAFT_PREFIX = "sutit:form-draft:";

export const formDraftKey = (formId: string) => `${DRAFT_PREFIX}${formId}`;

export const clearFormDraft = (formId: string) => {
  try {
    localStorage.removeItem(formDraftKey(formId));
  } catch {
    // Storage can be unavailable (private mode, quota): drafts are best-effort.
  }
};

interface DraftState {
  formData: Record<string, any>;
  selectedProducts: Record<string, { quantity: number; storeId: string }>;
  phoneNumber: Ref<string>;
  currentStep: Ref<number>;
  fieldIds: () => Set<string>;
  maxStep: () => number;
}

/**
 * Keeps a respondent's in-progress answers in localStorage so a refresh or a dropped
 * connection does not wipe a long form. Pass no key (e.g. in the builder preview) to disable.
 */
export function useFormDraft(key: () => string | undefined, state: DraftState) {
  const restored = ref(false);

  const reset = (target: Record<string, any>) => {
    for (const k of Object.keys(target)) delete target[k];
  };

  onMounted(() => {
    const k = key();
    if (!k) return;
    try {
      const raw = localStorage.getItem(k);
      if (!raw) return;
      const draft = JSON.parse(raw);
      if (!draft?.savedAt || Date.now() - draft.savedAt > DRAFT_TTL_MS) {
        localStorage.removeItem(k);
        return;
      }
      // Only keep answers for fields that still exist on the form.
      const ids = state.fieldIds();
      const answers = Object.entries(draft.formData ?? {}).filter(([id]) => ids.has(id));
      const products = draft.selectedProducts ?? {};
      if (!answers.length && !Object.keys(products).length) return;

      Object.assign(state.formData, Object.fromEntries(answers));
      Object.assign(state.selectedProducts, products);
      state.phoneNumber.value = draft.phoneNumber ?? "";
      state.currentStep.value = Math.min(
        Math.max(1, Number(draft.currentStep) || 1),
        state.maxStep(),
      );
      restored.value = true;
    } catch {
      // Corrupt draft: ignore it.
    }
  });

  watchDebounced(
    [
      () => ({ ...state.formData }),
      () => ({ ...state.selectedProducts }),
      state.phoneNumber,
      state.currentStep,
    ],
    () => {
      const k = key();
      if (!k) return;
      try {
        localStorage.setItem(
          k,
          JSON.stringify({
            savedAt: Date.now(),
            formData: state.formData,
            selectedProducts: state.selectedProducts,
            phoneNumber: state.phoneNumber.value,
            currentStep: state.currentStep.value,
          }),
        );
      } catch {
        // Best-effort.
      }
    },
    { debounce: 500, deep: true },
  );

  const startOver = () => {
    const k = key();
    if (k) localStorage.removeItem(k);
    reset(state.formData);
    reset(state.selectedProducts);
    state.phoneNumber.value = "";
    state.currentStep.value = 1;
    restored.value = false;
  };

  return { restored, startOver };
}
