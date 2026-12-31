import assert from "node:assert/strict";
import { test } from "node:test";

import { toFormSaveError } from "../server/utils/form-save-error";
import type { FormSchema } from "../shared/types";
import { buildFieldName, findFormIssues } from "../shared/utils/form-issues";

// Nitro auto-imports createError on the server; stand in for it here.
Object.assign(globalThis, {
  createError: (input: { statusCode: number; message: string }) =>
    Object.assign(new Error(input.message), input),
});

const label = "Catering: please provide name, Location and contact details";
const prefix = "catering:_please_provide_name,_location_and_contact_details";

test("field names stay the same across repeated saves", () => {
  const first = buildFieldName(label, "textarea_1798618376168");
  assert.equal(first, `${prefix}_textarea_1798618376168`);
  assert.equal(buildFieldName(label, first), first);
  assert.equal(buildFieldName("Food", first), "food_textarea_1798618376168");
  assert.equal(buildFieldName("Food", buildFieldName("Food", "custom")), "food_custom");
});

test("names already stacked by earlier saves are repaired", () => {
  const stacked = `${`${prefix}_`.repeat(4)}textarea_1798618376168`;
  assert.equal(buildFieldName(label, stacked), `${prefix}_textarea_1798618376168`);
});

test("a very long label still gives a name that fits", () => {
  const name = buildFieldName("x".repeat(500), "text_1798618376168");
  assert.equal(name.length, 255);
  assert.ok(name.endsWith("_text_1798618376168"));
});

test("issues name the page and field to fix", () => {
  const form = {
    title: "Event",
    slug: "event",
    price: 0,
    pages: [{ title: "Page 1", fields: [{ label: "a".repeat(501), name: "a" }] }],
    stores: [],
  } as unknown as FormSchema;
  const issues = findFormIssues(form);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].step, "fields");
  assert.match(issues[0].message, /^Page 1, field 1 .*label is too long \(501 characters\)/);
});

test("database errors become readable and never expose SQL", () => {
  const dbError = (cause: object) => Object.assign(new Error("Failed query: update ..."), { cause });
  assert.equal(toFormSaveError(dbError({ code: "22001" })).statusCode, 422);
  assert.equal(
    toFormSaveError(dbError({ code: "23505", constraint: "forms_slug_unique" })).statusCode,
    409,
  );
  const unknown = toFormSaveError(dbError({ code: "XX000" }));
  assert.equal(unknown.statusCode, 500);
  assert.doesNotMatch(unknown.message, /query/i);
});
