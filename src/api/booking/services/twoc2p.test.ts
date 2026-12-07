import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import jwt from "jsonwebtoken";

import { decodeIncomingPayload, safeFrontendReturnUrl } from "./twoc2p.ts";

const SECRET = "test-secret-not-real";
const saved = { ...process.env };

beforeEach(() => {
  process.env.TWOC2P_SECRET_KEY = SECRET;
  process.env.TWOC2P_MERCHANT_ID = "test-merchant";
  process.env.TWOC2P_ENV = "sandbox";
  process.env.FRONTEND_URL = "https://www.example.com";
  delete process.env.BOOKING_RETURN_URL_ORIGINS;
  delete process.env.TWOC2P_ALLOW_UNVERIFIED_CALLBACK;
  delete process.env.TWOC2P_FRONTEND_RETURN_URL;
});
afterEach(() => {
  process.env = { ...saved };
});

describe("decodeIncomingPayload (2C2P callback)", () => {
  it("accepts a payload signed with the merchant secret", () => {
    const token = jwt.sign({ invoiceNo: "BK1", respCode: "0000" }, SECRET, { algorithm: "HS256" });
    assert.equal(decodeIncomingPayload({ payload: token }).invoiceNo, "BK1");
  });

  it("rejects a plain JSON body (unsigned)", () => {
    assert.throws(() => decodeIncomingPayload({ invoiceNo: "BK1", respCode: "0000", amount: 1 }));
  });

  it("rejects a payload signed with another key", () => {
    const forged = jwt.sign({ invoiceNo: "BK1", respCode: "0000" }, "attacker", { algorithm: "HS256" });
    assert.throws(() => decodeIncomingPayload({ payload: forged }), /signature/);
  });

  it("rejects alg=none tokens", () => {
    const none = jwt.sign({ invoiceNo: "BK1", respCode: "0000" }, "", { algorithm: "none" });
    assert.throws(() => decodeIncomingPayload({ payload: none }));
  });

  it("never skips verification in production, even with the dev flag", () => {
    process.env.TWOC2P_ALLOW_UNVERIFIED_CALLBACK = "true";
    process.env.NODE_ENV = "production";
    const forged = jwt.sign({ invoiceNo: "BK1" }, "attacker", { algorithm: "HS256" });
    assert.throws(() => decodeIncomingPayload({ payload: forged }));
  });
  it("dev escape needs TWOC2P_ENV=sandbox set explicitly", () => {
    process.env.TWOC2P_ALLOW_UNVERIFIED_CALLBACK = "true";
    process.env.NODE_ENV = "development";
    delete process.env.TWOC2P_ENV;
    const forged = jwt.sign({ invoiceNo: "BK1" }, "attacker", { algorithm: "HS256" });
    assert.throws(() => decodeIncomingPayload({ payload: forged }));
    process.env.TWOC2P_ENV = "sandbox";
    assert.equal(decodeIncomingPayload({ payload: forged }).invoiceNo, "BK1");
  });

  it("dev escape never returns a non-object payload", () => {
    process.env.TWOC2P_ALLOW_UNVERIFIED_CALLBACK = "true";
    process.env.NODE_ENV = "development";
    assert.throws(() => decodeIncomingPayload({ payload: "not-a-jwt" }));
  });
});

describe("safeFrontendReturnUrl (open-redirect guard)", () => {
  const fallback = "https://www.example.com/booking/payment-result";

  it("keeps URLs on the frontend origin", () => {
    assert.equal(safeFrontendReturnUrl("https://www.example.com/booking/payment-result?x=1"), "https://www.example.com/booking/payment-result?x=1");
  });

  it("replaces foreign, look-alike and non-http URLs with the default", () => {
    for (const bad of [
      "https://evil.example/steal",
      "https://www.example.com.evil.example/",
      "https://www.example.com@evil.example/",
      "javascript:alert(1)",
      "//evil.example/x",
      "not a url",
    ]) {
      assert.equal(safeFrontendReturnUrl(bad), fallback, bad);
    }
  });

  it("allows extra origins from BOOKING_RETURN_URL_ORIGINS", () => {
    process.env.BOOKING_RETURN_URL_ORIGINS = "https://staging.example.com, http://localhost:3000";
    assert.equal(safeFrontendReturnUrl("http://localhost:3000/booking/payment-result"), "http://localhost:3000/booking/payment-result");
  });

  it("uses the default when nothing is given", () => {
    assert.equal(safeFrontendReturnUrl(undefined), fallback);
  });
});
