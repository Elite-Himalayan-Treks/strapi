import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { clean, escapeHtml, isHoneypotFilled, validateInquiry } from "./validate.ts";

const TODAY = "2026-12-07";
const good = {
  name: "Anna Müller",
  email: "Anna@Example.com",
  phone: "+49 170 1234567",
  country: "Germany",
  message: "We are two people looking at the Gokyo trek in late March.",
  tripDocumentId: "tutwmq93c1fh4cm6aq66s0b0",
  preferred_date: "2027-03-20",
  group_size: "2",
  source_page: "/trekking/gokyo-lakes-trek",
};

describe("validateInquiry", () => {
  it("accepts a normal inquiry and normalises it", () => {
    const r = validateInquiry(good, TODAY);
    assert.equal(r.ok, true);
    if (r.ok) {
      assert.equal(r.value.email, "anna@example.com");
      assert.equal(r.value.groupSize, 2);
      assert.equal(r.value.preferredDate, "2027-03-20");
    }
  });

  it("rejects missing or invalid core fields", () => {
    const r = validateInquiry({ name: "A", email: "nope", message: "hi" }, TODAY);
    assert.equal(r.ok, false);
    if (!r.ok) assert.deepEqual(Object.keys(r.errors).sort(), ["email", "message", "name"]);
  });

  it("rejects past, impossible and malformed dates", () => {
    for (const d of ["2020-01-01", "2027-02-30", "20-03-2027"]) {
      const r = validateInquiry({ ...good, preferred_date: d }, TODAY);
      assert.equal(r.ok, false, d);
    }
  });

  it("rejects bad group size, phone and trip id", () => {
    for (const patch of [{ group_size: 0 }, { group_size: 2.5 }, { group_size: 101 }, { phone: "<script>" }, { tripDocumentId: "../../etc" }]) {
      assert.equal(validateInquiry({ ...good, ...patch }, TODAY).ok, false, JSON.stringify(patch));
    }
  });

  it("enforces length limits", () => {
    assert.equal(validateInquiry({ ...good, message: "x".repeat(5001) }, TODAY).ok, false);
    assert.equal(validateInquiry({ ...good, name: "x".repeat(121) }, TODAY).ok, false);
    assert.equal(validateInquiry({ ...good, message: "x".repeat(5000) }, TODAY).ok, true);
  });

  it("ignores internal fields sent by the client", () => {
    const r = validateInquiry({ ...good, inquiry_status: "closed", type: "admin" }, TODAY);
    assert.equal(r.ok, true);
    if (r.ok) assert.equal("inquiry_status" in r.value || "type" in r.value, false);
  });
});

describe("helpers", () => {
  it("clean strips control characters but keeps newlines", () => {
    assert.equal(clean("  a\u0000b\r\nc\n\n\n\nd  ", 100), "ab\nc\n\nd");
  });

  it("clean treats objects and arrays as missing", () => {
    assert.equal(clean({ a: 1 }, 100), "");
    assert.equal(clean(["a", "b"], 100), "");
    assert.equal(validateInquiry({ ...good, name: { a: 1 } }, TODAY).ok, false);
  });

  it("honeypot detects filled hidden fields", () => {
    assert.equal(isHoneypotFilled({ website: "" }), false);
    assert.equal(isHoneypotFilled({ website: "http://spam" }), true);
    assert.equal(isHoneypotFilled({ company_website: "x" }), true);
  });

  it("escapeHtml neutralises markup for emails", () => {
    assert.equal(escapeHtml(`<img src=x onerror="a">&'`), "&lt;img src=x onerror=&quot;a&quot;&gt;&amp;&#39;");
  });
});
