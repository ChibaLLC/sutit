import type { ValidationRule } from "~~/shared/types";

/** The parts of a field validation needs; satisfied by both the client schema and a DB row. */
export interface ValidatableField {
  type: string;
  label?: string;
  required?: boolean | null;
  validation?: unknown;
}

/** Upload limit enforced by /api/uploads (server/services/upload.service.ts). */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?[\d\s()-]{7,20}$/;

export const isEmptyValue = (value: unknown) =>
  value == null ||
  (typeof value === "string" && value.trim() === "") ||
  (Array.isArray(value) && value.length === 0);

/** Returns an error message for the field's current value, or null if it is valid. */
export function validateFormField(field: ValidatableField, value: unknown): string | null {
  // A toggle is a yes/no answer: off is a valid answer, so it is never "missing".
  if (field.type === "toggle") return null;
  // A required checkbox (e.g. "I agree to the terms") must be ticked.
  if (field.type === "checkbox") {
    return field.required && value !== true && value !== "true"
      ? "Please tick this to continue"
      : null;
  }

  if (isEmptyValue(value)) {
    if (!field.required) return null;
    if (["select", "radio"].includes(field.type)) return "Please choose an option";
    if (field.type === "multiselect") return "Please choose at least one option";
    if (field.type === "file") return "Please upload a file";
    return "This field is required";
  }

  const text = String(value).trim();
  if (field.type === "email" && !EMAIL_RE.test(text)) return "Enter a valid email address";
  if (field.type === "phone" && !PHONE_RE.test(text)) return "Enter a valid phone number";
  if (field.type === "number" && Number.isNaN(Number(text))) return "Enter a valid number";
  if (field.type === "url") {
    try {
      new URL(/^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`);
    } catch {
      return "Enter a valid link";
    }
  }

  const rules = Array.isArray(field.validation) ? (field.validation as ValidationRule[]) : [];
  for (const rule of rules) {
    if (rule.value == null || rule.value === "") continue;
    const limit = Number(rule.value);
    const size = field.type === "number" ? Number(text) : text.length;
    if (rule.type === "min" && size < limit) return rule.message;
    if (rule.type === "max" && size > limit) return rule.message;
    if (rule.type === "pattern") {
      try {
        if (!new RegExp(String(rule.value)).test(text)) return rule.message;
      } catch {
        // Ignore a malformed pattern set by the form owner rather than block the respondent.
      }
    }
  }

  return null;
}

/**
 * Checks every field of a form against submitted answers.
 * Returns one entry per invalid field, empty when the submission is complete.
 */
export function validateFormAnswers(
  pages: { fields: (ValidatableField & { id: string; deletedAt?: unknown })[] }[],
  answers: Record<string, unknown>,
) {
  const errors: { fieldId: string; label: string; message: string }[] = [];
  for (const page of pages) {
    for (const field of page.fields) {
      if (field.deletedAt) continue;
      const message = validateFormField(field, answers?.[field.id]);
      if (message) errors.push({ fieldId: field.id, label: field.label ?? "", message });
    }
  }
  return errors;
}
