import assert from "node:assert/strict";
import { nameSuite, recordCase, writeReport } from "./lib/case-report.mjs";

import { groupByField } from "./.compiled-field-messages.mjs";
import { apiFieldErrorList } from "./.compiled-api-error.mjs";
import { ApiClientError } from "./.stub-api-client.mjs";

const t = (key) => key;

assert.equal(Object.keys(groupByField([])).length, 0, "empty input must produce no keys");

const grouped = groupByField([
  { field: "credentials", message: "first" },
  { field: "credentials", message: "second" },
  { field: "base_url", message: "third" },
]);
assert.deepEqual([...grouped.credentials], ["first", "second"], "one field keeps every message in order");
assert.deepEqual([...grouped.base_url], ["third"], "sibling fields stay separate");

// Object.prototype member names are the reason the map has a null prototype:
// on a plain object `map[field] ??= []` would keep the inherited member and the
// following push would throw.
for (const field of ["toString", "constructor", "hasOwnProperty", "valueOf", "__proto__"]) {
  const map = groupByField([{ field, message: "kept" }]);
  assert.equal(Object.getPrototypeOf(map), null, `field ${field} must not inherit a prototype`);
  assert.deepEqual([...map[field]], ["kept"], `field ${field} lost its message`);
}

// The empty branch of apiFieldErrorList is what regressed last round: returning a
// plain object passed every other assertion here.
const emptyFromPlainError = apiFieldErrorList(new Error("boom"), t);
assert.equal(
  Object.getPrototypeOf(emptyFromPlainError),
  null,
  "a non-API error must return the null-prototype map, not a plain object",
);
assert.equal(Object.keys(emptyFromPlainError).length, 0, "a non-API error must produce no field groups");

// The API branch goes through the same map, so a field named after an inherited
// member still allocates its own list.
const apiError = new ApiClientError(422, {
  error: {
    reason: "validation_failed",
    details: [
      { field: "toString", reason: "credential_value_required", message: "first", params: { key: "a" } },
      { field: "toString", reason: "credential_value_required", message: "second", params: { key: "b" } },
    ],
  },
});
const fromAPI = apiFieldErrorList(apiError, t);
assert.equal(Object.getPrototypeOf(fromAPI), null, "the API branch must return the null-prototype map");
assert.deepEqual([...fromAPI.toString], ["errors.validation_failed", "errors.validation_failed"]);

console.log("field-messages: ALL PASS");

nameSuite("field-messages", import.meta.url);
// File-level verification registered under the name the coverage inventory uses.
recordCase("field-messages", true);
writeReport();
