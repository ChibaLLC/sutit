import { computed } from "vue";
import type { FormSchema } from "~~/shared/types";

// Must match toWholeShillings() in server/services/submissions.service.ts: M-Pesa charges whole KES.
const whole = (value: unknown) => Math.max(0, Math.round(Number(value) || 0));

export function useFormTotal(
  form: () => FormSchema,
  selected: () => Record<string, { quantity: number; storeId: string }>,
) {
  const productDetails = computed(() =>
    Object.entries(selected()).flatMap(([id, selection]) => {
      const store = form().stores?.find((store) => String(store.id) === String(selection.storeId));
      const product = store?.items.find((item) => String(item.id) === id);
      return product
        ? [{ name: product.name, price: whole(product.price), quantity: selection.quantity }]
        : [];
    }),
  );
  const productsTotal = computed(() =>
    productDetails.value.reduce((total, item) => total + item.price * item.quantity, 0),
  );
  const grandTotal = computed(() => whole(form().price) + productsTotal.value);
  return { productDetails, productsTotal, grandTotal };
}
