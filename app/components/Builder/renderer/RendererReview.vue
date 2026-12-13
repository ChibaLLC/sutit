<script setup lang="ts">
  import { FileText, Package, Pencil, AlertCircle } from "lucide-vue-next";
  import type { FormField, FormSchema } from "~~/shared/types";
  import { isEmptyValue } from "~~/shared/utils/form-validation";

  const props = defineProps<{
    form: FormSchema;
    formData: Record<string, any>;
    selectedProducts: Record<string, { quantity: number; storeId: string }>;
    phoneNumber: string;
    phoneError?: string | null;
    isSubmitting: boolean;
  }>();

  const emit = defineEmits<{
    "update:phoneNumber": [value: string];
    submit: [];
    "edit-page": [pageIndex: number];
    "edit-products": [];
  }>();

  const formatValue = (field: FormField, value: any): string => {
    if (field.type === "checkbox" || field.type === "toggle") return value ? "Yes" : "No";
    if (isEmptyValue(value)) return "Not provided";
    if (Array.isArray(value)) return value.join(", ");
    if (field.type === "file") return String(value).split("/").pop() ?? String(value);
    return String(value);
  };

  const { productDetails, productsTotal, grandTotal } = useFormTotal(
    () => props.form,
    () => props.selectedProducts,
  );
</script>

<template>
  <div class="space-y-6">
    <!-- Form data review -->
    <div v-for="(page, pi) in form.pages" :key="page.id" class="space-y-3">
      <div class="flex items-center gap-2">
        <FileText class="text-muted-foreground h-4 w-4" />
        <h3 class="flex-1 text-sm font-semibold">{{ page.title || `Page ${pi + 1}` }}</h3>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          class="h-8 text-xs"
          @click="emit('edit-page', pi)"
        >
          <Pencil class="mr-1 h-3 w-3" />
          Edit
        </Button>
      </div>
      <Card>
        <CardContent class="space-y-3 p-4">
          <div v-for="field in page.fields" :key="field.id" class="flex justify-between gap-4">
            <span class="text-muted-foreground text-sm">{{ field.label }}</span>
            <span
              class="text-right text-sm font-medium break-words"
              :class="
                isEmptyValue(formData[field.id]) ? 'text-muted-foreground font-normal italic' : ''
              "
              >{{ formatValue(field, formData[field.id]) }}</span
            >
          </div>
          <p v-if="!page.fields.length" class="text-muted-foreground text-sm italic">No fields</p>
        </CardContent>
      </Card>
    </div>

    <!-- Products review -->
    <div v-if="productDetails.length" class="space-y-3">
      <div class="flex items-center gap-2">
        <Package class="text-muted-foreground h-4 w-4" />
        <h3 class="flex-1 text-sm font-semibold">Products</h3>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          class="h-8 text-xs"
          @click="emit('edit-products')"
        >
          <Pencil class="mr-1 h-3 w-3" />
          Edit
        </Button>
      </div>
      <Card>
        <CardContent class="space-y-2 p-4">
          <div v-for="(item, i) in productDetails" :key="i" class="flex justify-between text-sm">
            <span>{{ item.name }} x{{ item.quantity }}</span>
            <span class="font-medium">KES {{ (item.price * item.quantity).toLocaleString() }}</span>
          </div>
        </CardContent>
      </Card>
    </div>

    <!-- Payment section -->
    <div v-if="grandTotal > 0" class="space-y-4">
      <Separator />
      <div class="text-muted-foreground flex justify-between text-sm">
        <span>Form fee</span
        ><span>KES {{ Math.round(Number(form.price) || 0).toLocaleString() }}</span>
      </div>
      <div v-if="productDetails.length" class="text-muted-foreground flex justify-between text-sm">
        <span>Products</span><span>KES {{ productsTotal.toLocaleString() }}</span>
      </div>
      <div class="flex items-center justify-between py-2">
        <span class="font-semibold">Total</span>
        <span class="text-primary text-lg font-bold">KES {{ grandTotal.toLocaleString() }}</span>
      </div>

      <div id="field-payment-phone" class="scroll-mt-28 space-y-2">
        <Label for="payment-phone" class="flex items-center gap-2 text-sm font-medium">
          <div class="flex h-5 w-5 items-center justify-center rounded-full bg-green-600">
            <span class="text-[10px] font-bold text-white">M</span>
          </div>
          M-Pesa Phone Number
        </Label>
        <Input
          id="payment-phone"
          type="tel"
          autocomplete="tel"
          :model-value="phoneNumber"
          @update:model-value="emit('update:phoneNumber', $event)"
          inputmode="tel"
          placeholder="0712 345 678"
          class="h-11"
          :aria-invalid="phoneError ? true : undefined"
          :aria-describedby="phoneError ? 'payment-phone-error' : 'payment-phone-hint'"
          @keydown.enter.prevent="emit('submit')"
        />
        <p
          v-if="phoneError"
          id="payment-phone-error"
          role="alert"
          class="text-destructive flex items-center gap-1.5 text-xs font-medium"
        >
          <AlertCircle class="h-3.5 w-3.5 shrink-0" />
          {{ phoneError }}
        </p>
        <p v-else id="payment-phone-hint" class="text-muted-foreground text-xs">
          You'll get a prompt on this phone to enter your M-Pesa PIN
        </p>
      </div>

      <Card class="border-green-200 bg-green-50">
        <CardContent class="p-3">
          <ol class="list-inside list-decimal space-y-1 text-xs text-green-700">
            <li>Tap Pay below to get a payment prompt on your phone</li>
            <li>Enter your M-Pesa PIN on your phone</li>
            <li>Wait for confirmation</li>
          </ol>
        </CardContent>
      </Card>
    </div>
  </div>
</template>
