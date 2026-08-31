/**
 * Unit tests for the findings/sqlReviews read-side pure formatters
 * (08-31-findings-sqlreviews-readside test-plan-unit.md UT-011/UT-012).
 * The functions live in src-client/findings-format.js — a react-free
 * module — because panel.jsx imports react (host-shell peer dependency,
 * not installed locally) and cannot load under `node --test`
 * (same pattern as rail-helpers.test.mjs).
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  formatFixRate,
  findingsSummaryLine,
} from "../../src-client/findings-format.js";

// --- UT-011 修复率徽标文案：null → unknown，不伪装 --------------------------

test("UT-011 formatFixRate：0.5→50% / null→unknown（非 0%）/ 1→100%", () => {
  assert.equal(formatFixRate(0.5), "50%");
  assert.equal(formatFixRate(null), "unknown");
  assert.equal(formatFixRate(1), "100%");
  // boundary guards: genuine 0 stays 0% (a computed value, not unknown);
  // undefined / non-finite degrade to unknown, never a fabricated number
  assert.equal(formatFixRate(0), "0%");
  assert.equal(formatFixRate(undefined), "unknown");
  assert.equal(formatFixRate(Number.NaN), "unknown");
});

// --- UT-012 任务卡 findings 摘要行文案 ---------------------------------------

test("UT-012 findingsSummaryLine：含 total 与 P0/P1 未闭环数；null 可判空", () => {
  const line = findingsSummaryLine({ total: 3, openP0P1: 1, p0p1FixRate: 0.5 });
  assert.match(line, /3/);
  assert.match(line, /1/);
  assert.match(line, /P0\/P1 未闭环/);
  // absent projection → null (caller hides the row entirely)
  assert.equal(findingsSummaryLine(null), null);
  assert.equal(findingsSummaryLine(undefined), null);
  // total missing → null too (unknown, not "0 findings")
  assert.equal(findingsSummaryLine({ openP0P1: 2 }), null);
});
