import test, { after, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// Run from the project root. Do not contact any external service.
const out = mkdtempSync(join(tmpdir(), "tiltshield-test-"));
after(() => rmSync(out, { recursive: true, force: true }));
execFileSync(process.execPath, [
  "node_modules/typescript/bin/tsc", "--ignoreConfig", "--module", "nodenext",
  "--target", "es2023", "--strict", "--skipLibCheck", "--types", "node",
  "--outDir", out, "--rootDir", ".", "api/distributors.ts",
], { stdio: "inherit" });
writeFileSync(join(out, "package.json"), JSON.stringify({ type: "module" }));
const { default: api } = await import(pathToFileURL(join(out, "api/distributors.js")).href);
const { CUSTOMERS } = await import(pathToFileURL(join(out, "src/lib/distributor.js")).href);
const endpoint = "https://www.tiltshieldusa.com/api/distributors";
const origin = new URL(endpoint).origin;
const original = globalThis.fetch;
let calls, provider;
// The endpoint's abuse limits run on Date.now(); each test starts a day later, with fresh windows.
mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-16T12:00:00Z") });
const DAY = 24 * 60 * 60 * 1000;
after(() => { globalThis.fetch = original; mock.timers.reset(); });
beforeEach(() => {
  mock.timers.tick(DAY + 1);
  calls = [];
  provider = () => Response.json({ id: "test-only" });
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init, message: JSON.parse(init.body) });
    return provider();
  };
  process.env.RESEND_API_KEY = "not-a-real-key";
  process.env.DISTRIBUTOR_FROM = "forms@example.invalid";
});
const pdf = "%PDF-1.4\n%Synthetic signature fixture\n%%EOF";
function base() {
  const form = new FormData();
  for (const [key, value] of Object.entries({
    companyName: "Example Supply", contactName: "Taylor Test", email: "test@example.invalid",
    phone: "+1 (404) 555-0176 ext. 3", cityState: "Atlanta, GA",
  })) form.set(key, value);
  form.set("certificate", new File([pdf], "sample.pdf", { type: "application/pdf" }));
  return form;
}
// Each request comes from its own address unless a test names one, as Vercel's x-real-ip would show.
const addresses = (function* () { for (let i = 1; ; i++) yield "198.51.100." + (i % 250); })();
function send(form, source = origin, ip = addresses.next().value) {
  return api.fetch(new Request(endpoint, { method: "POST", body: form, headers: { origin: source, "x-real-ip": ip } }));
}
test("Only the six specified fields are required", async () => {
  const valid = await send(base());
  assert.equal(valid.status, 200);
  assert.deepEqual(await valid.json(), { ok: true });
  assert.equal(valid.headers.get("cache-control"), "no-store");
  assert.equal(calls.length, 1);
  for (const key of base().keys()) {
    const form = base(); form.delete(key);
    const res = await send(form);
    assert.equal(res.status, 422);
    assert.ok((await res.json()).errors[key]);
  }
  assert.equal(calls.length, 1);
});
test("Multipart submission includes every selection and the original bytes with a fixed recipient", async () => {
  const form = base();
  form.set("annualCovers", "250");
  form.set("title", "Sales manager");
  form.set("territory", "MA, CT");
  form.set("website", "example.com");
  for (const name of CUSTOMERS) form.append("customerTypes", name);
  assert.equal(CUSTOMERS.length, 8);
  assert.equal((await send(form)).status, 200);
  const { message, url } = calls[0];
  assert.equal(url, "https://api.resend.com/emails");
  assert.deepEqual(message.to, ["info@tiltshieldusa.com"]);
  assert.equal(message.from, "forms@example.invalid");
  assert.equal(message.reply_to, "test@example.invalid");
  assert.equal(message.attachments[0].filename, "resale-certificate.pdf");
  assert.equal(Buffer.from(message.attachments[0].content, "base64").toString(), pdf);
  for (const v of [...CUSTOMERS, "250", "MA, CT", "Sales manager", "example.com"]) assert.ok(message.text.includes(v));
});
test("Identical retries reuse the idempotency key. Changes use a new one", async () => {
  const form = base(); form.set("annualCovers", "1,200");
  await send(form); await send(form);
  form.set("companyName", "Second Supplier"); await send(form);
  const ids = calls.map(c => c.init.headers["Idempotency-Key"]);
  assert.ok(ids[0]); assert.equal(ids[0], ids[1]); assert.notEqual(ids[0], ids[2]);
  assert.match(calls[0].message.text, /1200/);
});
test("Bad fields and invalid options never reach email", async () => {
  for (const [key, value] of [
    ["companyName", "   "], ["customerTypes", "Invalid category"], ["phone", "abc"],
    ["email", "test"], ["email", "test@example.com\ncc:bad@example.com"],
    ["website", "javascript:void(0)"], ["annualCovers", "-2"], ["annualCovers", "1.5"],
  ]) {
    const form = base(); form.set(key, value);
    const res = await send(form);
    assert.equal(res.status, 422); assert.ok((await res.json()).errors[key]);
  }
  assert.equal(calls.length, 0);
});
test("Reject empty, mislabelled, excessive and multiple attachments", async () => {
  for (const [name, type, content, expected] of [
    ["empty.pdf", "application/pdf", "", 422], ["renamed.pdf", "application/pdf", "plain text", 422],
    ["bad.txt", "text/plain", pdf, 422], ["wrong.jpg", "application/pdf", pdf, 422],
    ["big.pdf", "application/pdf", new Uint8Array(4000001), 413],
  ]) {
    const form = base(); form.set("certificate", new File([content], name, { type }));
    assert.equal((await send(form)).status, expected);
  }
  const form = base(); form.append("certificate", form.get("certificate"));
  assert.equal((await send(form)).status, 422); assert.equal(calls.length, 0);
});
test("Image formats and file limit boundary", async () => {
  const form = base();
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
  form.set("certificate", new File([png], "scan.PNG", { type: "image/png" }));
  assert.equal((await send(form)).status, 200);
  form.set("certificate", new File([new Uint8Array([255,216,255,224,255,217])], "scan.jpeg", { type: "image/jpeg" }));
  assert.equal((await send(form)).status, 200);
  form.set("certificate", new File(["%PDF-", new Uint8Array(3999990), "%%EOF"], "document.pdf", { type: "application/pdf" }));
  assert.equal((await send(form)).status, 200);
});
test("Decline wrong method, unexpected origin, JSON, honeypot and recipient overrides", async () => {
  assert.equal((await api.fetch(new Request(endpoint))).status, 405);
  assert.equal((await send(base(), "https://example.invalid")).status, 403);
  assert.equal((await send("{}")).status, 415);
  for (const key of ["_honey", "to"]) {
    const form = base(); form.set(key, "unexpected"); assert.equal((await send(form)).status, 400);
  }
  assert.equal(calls.length, 0);
});
test("No fake success on missing configuration, rejection, ambiguous acceptance or network failure", async () => {
  for (const fn of [
    () => Response.json({ id: "bad" }, { status: 401 }),
    () => Response.json({}), () => new Response("not JSON"), () => { throw Error("offline"); },
  ]) {
    provider = fn;
    const res = await send(base());
    assert.equal(res.status, 502); assert.deepEqual(await res.json(), { ok: false });
  }
  provider = () => new Response("", { status: 429 });
  assert.equal((await send(base())).status, 429);
  delete process.env.RESEND_API_KEY;
  assert.equal((await send(base())).status, 503);
});
test("One address gets 10 requests per 10 minutes and 3 emails per day", async () => {
  for (let i = 0; i < 10; i++) assert.equal((await send("{}", origin, "203.0.113.7")).status, 415);
  const blocked = await send(base(), origin, "203.0.113.7");
  assert.equal(blocked.status, 429);
  assert.deepEqual(await blocked.json(), { ok: false });
  assert.equal(calls.length, 0, "A blocked request is not read or sent");
  assert.equal((await send(base(), origin, "203.0.113.8")).status, 200, "Other addresses are unaffected");
  mock.timers.tick(10 * 60 * 1000);
  for (let i = 0; i < 3; i++) assert.equal((await send(base(), origin, "203.0.113.7")).status, 200);
  assert.equal((await send(base(), origin, "203.0.113.7")).status, 429);
  assert.equal(calls.length, 4);
  mock.timers.tick(DAY);
  assert.equal((await send(base(), origin, "203.0.113.7")).status, 200, "The daily window resets");
});
test("Failed sends count, and invalid applications do not use up the email allowance", async () => {
  provider = () => { throw Error("offline"); };
  for (let i = 0; i < 3; i++) assert.equal((await send(base(), origin, "203.0.113.9")).status, 502);
  provider = () => Response.json({ id: "test-only" });
  assert.equal((await send(base(), origin, "203.0.113.9")).status, 429);
  const form = base(); form.set("phone", "abc");
  for (let i = 0; i < 5; i++) assert.equal((await send(form, origin, "203.0.113.10")).status, 422);
  assert.equal((await send(base(), origin, "203.0.113.10")).status, 200);
});
test("One running instance sends at most 10 emails an hour", async () => {
  for (let i = 0; i < 10; i++) assert.equal((await send(base())).status, 200);
  assert.equal((await send(base())).status, 429);
  assert.equal(calls.length, 10);
  mock.timers.tick(60 * 60 * 1000);
  assert.equal((await send(base())).status, 200);
});
test("Addresses are counted by IPv4 address and IPv6 /64 block", async () => {
  for (const ip of ["2001:db8:1:2::1", "2001:0db8:0001:0002:ffff::9", "2001:db8:1:2:aaaa:bbbb:cccc:dddd"])
    assert.equal((await send(base(), origin, ip)).status, 200, ip);
  assert.equal((await send(base(), origin, "2001:db8:1:2::abcd")).status, 429, "Same /64 block");
  assert.equal((await send(base(), origin, "2001:db8:1:3::1")).status, 200, "Next /64 block");
  for (let i = 0; i < 3; i++) assert.equal((await send(base(), origin, "::ffff:192.0.2.1")).status, 200);
  assert.equal((await send(base(), origin, "192.0.2.1")).status, 429, "IPv4 written as IPv6 is the same address");
  assert.equal((await send(base(), origin, "::ffff:192.0.2.2")).status, 200);
  mock.timers.tick(60 * 60 * 1000); // Past this instance's hourly email cap.
  const forwarded = () => api.fetch(new Request(endpoint, { method: "POST", body: base(),
    headers: { origin, "x-forwarded-for": "192.0.2.50, 10.0.0.1" } }));
  for (let i = 0; i < 3; i++) assert.equal((await forwarded()).status, 200);
  assert.equal((await forwarded()).status, 429, "Falls back to the first x-forwarded-for address");
});
test("Build creates page-specific share metadata without changing home", () => {
  const home = readFileSync("dist/index.html", "utf8");
  const page = readFileSync("dist/distributors.html", "utf8");
  assert.ok(!home.includes("Distributors | TiltShield"));
  assert.ok(home.includes('<meta property="og:image" content="https://www.tiltshieldusa.com/tiltshield-stacked-og.png" />'));
  assert.ok(page.includes('<meta property="og:title" content="Distributors | TiltShield" />'));
  assert.ok(page.includes('<link rel="canonical" href="https://www.tiltshieldusa.com/distributors" />'));
  assert.ok(page.includes('<meta property="og:image" content="https://www.tiltshieldusa.com/og/tiltshield-distributors-v1.jpg" />'));
});
test("Host routing serves share metadata with or without a trailing slash and keeps the API out of the SPA fallback", () => {
  const { rewrites } = JSON.parse(readFileSync("vercel.json", "utf8"));
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  assert.match(pkg.scripts.build, /node scripts\/build-share\.mjs && node scripts\/verify-share\.mjs$/);
  for (const source of ["/distributors", "/distributors/"])
    assert.ok(rewrites.some(r => r.source === source && r.destination === "/distributors.html"), source);
  const fallback = rewrites.find(r => r.destination === "/index.html");
  assert.equal(rewrites.at(-1), fallback, "The SPA fallback must stay last");
  const pattern = new RegExp("^" + fallback.source + "$");
  for (const path of ["/", "/privacy-policy", "/terms-of-use", "/distributors"]) assert.ok(pattern.test(path), path);
  assert.ok(!pattern.test("/api/distributors"));
  const { functions } = JSON.parse(readFileSync("vercel.json", "utf8"));
  assert.equal(functions["api/distributors.ts"].maxDuration, 30, "A slow request cannot hold the function for long");
});
