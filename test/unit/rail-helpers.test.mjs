/**
 * Unit tests for the detail-rail pure helpers (UT-022/UT-023,
 * 08-26-flowglass-borrow). The helpers live in src-client/rail-utils.js —
 * a react-free module — because detail-rail.jsx imports react (a peer
 * dependency provided by the host shell, not installed locally) and cannot
 * load under `node --test`. detail-rail.jsx re-exports them unchanged.
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  RAIL_WIDTH_DEFAULT,
  clampWidth,
  copyText,
} from "../../src-client/rail-utils.js";

// --- UT-022 clampWidth ----------------------------------------------------------

test("UT-022 clampWidth：100→280 / 420→420 / 999→720 / NaN→420", () => {
  assert.equal(clampWidth(100), 280);
  assert.equal(clampWidth(420), 420);
  assert.equal(clampWidth(999), 720);
  assert.equal(clampWidth(NaN), 420);
  assert.equal(clampWidth("bogus"), RAIL_WIDTH_DEFAULT);
  // boundaries and rounding
  assert.equal(clampWidth(280), 280);
  assert.equal(clampWidth(720), 720);
  assert.equal(clampWidth(279.6), 280);
  assert.equal(clampWidth(500.4), 500);
});

// --- UT-023 copyText degrade order ----------------------------------------------

/** Replace a global property (node's navigator is a configurable getter). */
function setGlobal(name, value) {
  const had = Object.prototype.hasOwnProperty.call(globalThis, name);
  const previous = globalThis[name];
  Object.defineProperty(globalThis, name, {
    value,
    configurable: true,
    writable: true,
    enumerable: true,
  });
  return () => {
    if (!had) {
      delete globalThis[name];
      return;
    }
    Object.defineProperty(globalThis, name, {
      value: previous,
      configurable: true,
      writable: true,
      enumerable: true,
    });
  };
}

test("UT-023 copyText 降级序：clipboard → textarea 选中 → failed", async () => {
  const order = [];

  // (1) clipboard available and succeeding → "clipboard"
  const restoreNav = setGlobal("navigator", {
    clipboard: {
      writeText: async (t) => {
        order.push(`clipboard:${t}`);
      },
    },
  });
  try {
    assert.equal(await copyText("hello"), "clipboard");
    assert.deepEqual(order, ["clipboard:hello"]);
  } finally {
    restoreNav();
  }

  // (2) clipboard throws, document available → textarea select branch
  const calls = [];
  const fakeTextarea = () => {
    const ta = {
      value: "",
      style: {},
      setAttribute() {
        calls.push("setAttribute");
      },
      select() {
        calls.push("select");
      },
      setSelectionRange(a, b) {
        calls.push(`range:${a}:${b}`);
      },
      remove() {
        calls.push("remove");
      },
    };
    return ta;
  };
  const restoreNav2 = setGlobal("navigator", {
    clipboard: {
      writeText: async () => {
        throw new Error("denied");
      },
    },
  });
  const restoreDoc = setGlobal("document", {
    createElement: fakeTextarea,
    body: { appendChild: (n) => calls.push("append") },
  });
  try {
    assert.equal(await copyText("fallback text"), "selected");
    assert.ok(calls.includes("append"), "textarea appended to the body");
    assert.ok(calls.includes("select"), "textarea selected");
    assert.ok(calls.includes("range:0:13"), "full selection range set");
  } finally {
    restoreNav2();
    restoreDoc();
  }

  // (3) neither clipboard nor document → "failed", never throws
  const restoreNav3 = setGlobal("navigator", {});
  const restoreDoc3 = setGlobal("document", undefined);
  try {
    assert.equal(await copyText("x"), "failed");
    assert.equal(await copyText("x"), "failed");
  } finally {
    restoreNav3();
    restoreDoc3();
  }
});
