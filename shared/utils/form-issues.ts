import type { FormSchema } from "../types";

/** Column limits from server/db/schema/form.ts. */
export const FORM_LIMITS = {
  title: 500,
  slug: 255,
  pageTitle: 255,
  fieldLabel: 500,
  fieldName: 255,
  fieldPlaceholder: 500,
  storeName: 255,
  productName: 255,
  payoutAccountNumber: 100,
  price: 99_999_999.99,
} as const;

export type FormIssueStep = "basics" | "pricing" | "fields" | "products";

export interface FormIssue {
  step: FormIssueStep;
  message: string;
}

/**
 * Builds a field's internal name: label prefix + the generated `type_timestamp` key.
 * Safe to run on every save: an existing prefix is replaced rather than stacked, which also
 * repairs names that earlier saves made too long.
 */
export function buildFieldName(label: string, name: string): string {
  const prefix = label.trim().split(/\s+/).join("_").toLowerCase();
  const generatedKey = name.match(/(?:^|_)([a-z]+_\d{10,})$/i)?.[1];
  if (!generatedKey && (name === prefix || name.startsWith(`${prefix}_`))) {
    return name.slice(0, FORM_LIMITS.fieldName);
  }
  const key = (generatedKey ?? name).slice(-100);
  return `${prefix.slice(0, FORM_LIMITS.fieldName - key.length - 1)}_${key}`;
}

const shorten = (text: string) => (text.length > 40 ? `${text.slice(0, 40).trimEnd()}…` : text);

/** Finds values the database would reject, described so the form owner can locate and fix them. */
export function findFormIssues(
  form: Pick<FormSchema, "title" | "slug" | "price" | "pages" | "stores"> & {
    payoutAccountNumber?: string | null;
  },
): FormIssue[] {
  const issues: FormIssue[] = [];
  const checkLength = (
    step: FormIssueStep,
    what: string,
    value: string | null | undefined,
    max: number,
  ) => {
    const length = value?.length ?? 0;
    if (length > max) {
      issues.push({
        step,
        message: `${what} is too long (${length} characters). Shorten it to ${max} or fewer.`,
      });
    }
  };
  const checkPrice = (step: FormIssueStep, what: string, value: unknown) => {
    if (Number(value) > FORM_LIMITS.price) {
      issues.push({ step, message: `${what} is too high. The maximum is 99,999,999.99.` });
    }
  };

  checkLength("basics", "The form name", form.title, FORM_LIMITS.title);
  checkLength("basics", "The form link", form.slug, FORM_LIMITS.slug);
  checkPrice("pricing", "The form price", form.price);
  checkLength(
    "pricing",
    "The paybill account number",
    form.payoutAccountNumber,
    FORM_LIMITS.payoutAccountNumber,
  );

  (form.pages ?? []).forEach((page, pageIndex) => {
    const pageName = `Page ${pageIndex + 1}`;
    checkLength("fields", `${pageName}: the page title`, page.title, FORM_LIMITS.pageTitle);
    (page.fields ?? []).forEach((field, fieldIndex) => {
      const where = `${pageName}, field ${fieldIndex + 1} ("${shorten(field.label ?? "")}")`;
      checkLength("fields", `${where}: the label`, field.label, FORM_LIMITS.fieldLabel);
      checkLength(
        "fields",
        `${where}: the placeholder`,
        field.placeholder,
        FORM_LIMITS.fieldPlaceholder,
      );
    });
  });

  (form.stores ?? []).forEach((store, storeIndex) => {
    const storeName = `Store ${storeIndex + 1}`;
    checkLength("products", `${storeName}: the store name`, store.name, FORM_LIMITS.storeName);
    (store.items ?? []).forEach((item, itemIndex) => {
      const where = `${storeName}, product ${itemIndex + 1} ("${shorten(item.name ?? "")}")`;
      checkLength("products", `${where}: the name`, item.name, FORM_LIMITS.productName);
      checkPrice("products", `${where}: the price`, item.price);
    });
  });

  return issues;
}
