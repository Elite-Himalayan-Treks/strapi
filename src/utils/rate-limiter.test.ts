import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { FixedWindowLimiter, clientKey } from "./rate-limiter.ts";

describe("FixedWindowLimiter", () => {
  it("allows up to max hits per window, then blocks until reset", () => {
    const l = new FixedWindowLimiter();
    const t0 = 1_000_000;
    for (let i = 0; i < 5; i++) assert.equal(l.hit("ip", 5, 60_000, t0).allowed, true);
    const blocked = l.hit("ip", 5, 60_000, t0 + 1000);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.retryAfterSec, 59);
    assert.equal(l.hit("ip", 5, 60_000, t0 + 60_001).allowed, true);
  });

  it("keeps clients separate", () => {
    const l = new FixedWindowLimiter();
    for (let i = 0; i < 3; i++) l.hit("a", 3, 60_000, 0);
    assert.equal(l.hit("a", 3, 60_000, 1).allowed, false);
    assert.equal(l.hit("b", 3, 60_000, 1).allowed, true);
  });

  it("stays bounded under many keys", () => {
    const l = new FixedWindowLimiter(100);
    for (let i = 0; i < 1000; i++) l.hit(`k${i}`, 1, 60_000, i);
    // @ts-expect-error private access for the test
    assert.ok(l.hits.size <= 100);
  });
});

describe("clientKey", () => {
  const secret = "s3cret-value-for-tests";
  it("uses the socket IP by default", () => {
    assert.equal(clientKey({ "x-client-ip": "1.2.3.4" }, "9.9.9.9", secret), "9.9.9.9");
  });
  it("trusts x-client-ip only with the matching proxy secret", () => {
    assert.equal(clientKey({ "x-client-ip": "1.2.3.4", "x-internal-proxy-secret": secret }, "9.9.9.9", secret), "1.2.3.4");
    assert.equal(clientKey({ "x-client-ip": "1.2.3.4", "x-internal-proxy-secret": "wrong" }, "9.9.9.9", secret), "9.9.9.9");
    assert.equal(clientKey({ "x-client-ip": "1.2.3.4", "x-internal-proxy-secret": "" }, "9.9.9.9", ""), "9.9.9.9");
  });
  it("rejects malformed forwarded IPs", () => {
    assert.equal(clientKey({ "x-client-ip": "evil; drop", "x-internal-proxy-secret": secret }, "9.9.9.9", secret), "9.9.9.9");
  });
});

describe("normalizeIp", async () => {
  const { normalizeIp } = await import("./rate-limiter.ts");
  it("groups IPv6 by /64 and unwraps IPv4-mapped addresses", () => {
    assert.equal(normalizeIp("2001:db8:abcd:12:1::5"), "2001:db8:abcd:12::/64");
    assert.equal(normalizeIp("2001:0db8:abcd:0012:ffff:ffff:ffff:ffff"), "2001:db8:abcd:12::/64");
    assert.equal(normalizeIp("::1"), "0:0:0:0::/64");
    assert.equal(normalizeIp("::ffff:203.0.113.7"), "203.0.113.7");
    assert.equal(normalizeIp("203.0.113.7"), "203.0.113.7");
  });
});
