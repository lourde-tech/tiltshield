// Optional integration test. Uses Vite preview + Playwright and a local API with outbound email mocked.
// Running this test cannot use production credentials or send real mail.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { preview } from "vite";

const { chromium } = await import(process.env.DISTRIBUTOR_PLAYWRIGHT || "playwright");
const work = mkdtempSync(join(tmpdir(), "ts-distributors-browser-"));
const originalFetch = globalThis.fetch;
let browser, server;
try {
  execFileSync(process.execPath, [
    "node_modules/typescript/bin/tsc", "--ignoreConfig", "--module", "nodenext",
    "--target", "es2023", "--strict", "--skipLibCheck", "--types", "node",
    "--outDir", work, "--rootDir", ".", "api/distributors.ts",
  ], { stdio: "inherit" });
  writeFileSync(join(work, "package.json"), JSON.stringify({ type: "module" }));
  const { default: api } = await import(pathToFileURL(join(work, "api/distributors.js")).href);
  process.env.RESEND_API_KEY = "mock-only";
  process.env.DISTRIBUTOR_FROM = "test@example.invalid";
  process.env.VERCEL_ENV = "development";
  server = await preview({ preview: { host: "127.0.0.1", port: 4173, strictPort: true, open: false } });
  const origin = "http://127.0.0.1:4173";
  browser = await chromium.launch({ executablePath: process.env.DISTRIBUTOR_CHROMIUM || undefined });
  const page = await browser.newPage({ reducedMotion: "reduce" });
  page.setDefaultTimeout(5500);
  const errors = [];
  page.on("pageerror", err => errors.push(err.message));
  let apiCalls = 0;
  let htmlFallback = false; // Simulates a host that answers the API path with the SPA shell.
  const emails = [];
  globalThis.fetch = async (url, init) => {
    assert.equal(url, "https://api.resend.com/emails");
    emails.push({ payload: JSON.parse(init.body), id: init.headers["Idempotency-Key"] });
    return emails.length === 1 ? new Response("mock rejection", { status: 502 }) : Response.json({ id: "test" });
  };
  await page.route("**/*", async route => {
    const req = route.request();
    if (new URL(req.url()).origin !== origin) return route.abort();
    if (new URL(req.url()).pathname !== "/api/distributors") return route.continue();
    apiCalls++;
    if (htmlFallback) return route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>TiltShield</title>" });
    const response = await api.fetch(new Request(req.url(), {
      method: req.method(), headers: req.headers(), body: req.postDataBuffer(),
    }));
    await route.fulfill({ status: response.status, contentType: "application/json", body: await response.text() });
  });
  const path = origin + "/distributors";
  await page.goto(origin);
  await page.locator("header nav a[href='/distributors']").click();
  await page.waitForURL(path);
  await page.reload();
  await page.getByRole("heading", { name: "Distributors", exact: true }).waitFor();
  assert.equal(await page.title(), "Distributors | TiltShield");
  assert.equal(await page.locator("main h1").count(), 1);
  assert.equal(await page.locator("footer nav a[href='/distributors']").count(), 1);
  assert.equal(await page.locator("header a[href='/#contact']").count(), 2);
  assert.equal(await page.locator("main [required]").count(), 6);
  assert.equal(await page.getByRole("checkbox").count(), 8);
  await page.evaluate(() => document.fonts.ready);
  // Chromium applies the new width's media queries on the next frame, so measure after it.
  const resize = async (width, height) => {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  };
  for (const width of [320, 375, 390, 640, 768, 1024, 1280, 1440]) {
    await resize(width, 900);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    if (width >= 640) {
      const aligned = await page.evaluate(() => document.querySelector("#dist-territory").offsetTop === document.querySelector("#dist-cityState").offsetTop);
      assert.ok(aligned, "Paired fields should align at " + width);
    }
    // Same rhythm as the pricing form: 28px label, 48px control, gap-5 between fields.
    const pitch = await page.evaluate(next => document.querySelector(next).getBoundingClientRect().top -
      document.querySelector("#dist-companyName").getBoundingClientRect().top, width >= 640 ? "#dist-title" : "#dist-contactName");
    assert.equal(pitch, 96, "Field rhythm should match the contact form at " + width);
    if (width >= 1024) {
      const fits = await page.evaluate(() => {
        const nav = document.querySelector("header nav").getBoundingClientRect();
        const logo = document.querySelector("header img").getBoundingClientRect();
        const button = document.querySelector("header div > a[href='/#contact']:last-child").getBoundingClientRect();
        return nav.left > logo.right && button.left > nav.right;
      });
      assert.ok(fits);
    }
  }
  console.log("PASS  Homepage entry, refresh, footer, six required fields and eight viewport widths");
  await resize(390, 844);
  const openMenu = page.getByRole("button", { name: "Open menu" });
  await openMenu.click();
  await page.locator("#mobile-nav a[href='/distributors'][aria-current=page]").waitFor();
  await page.keyboard.press("Escape");
  assert.ok(await openMenu.evaluate(el => document.activeElement === el));
  await page.getByRole("link", { name: "Go to application" }).click();
  await page.waitForURL(path + "#application");
  await page.waitForFunction(() => document.activeElement?.id === "application");
  const submit = page.locator("#distributor-form button[type=submit]");
  await submit.click();
  await page.waitForFunction(() => document.activeElement?.id === "dist-companyName");
  assert.equal(await page.locator("#distributor-form [aria-invalid=true]").count(), 6);
  assert.equal(apiCalls, 0);
  for (const [k,v] of Object.entries({
    companyName: "Example Supply", contactName: "Casey Test", email: "demo@example.invalid",
    phone: "(404) 555-0188", cityState: "Atlanta, GA", annualCovers: "250", website: "example.com",
  })) await page.locator("#dist-" + k).fill(v);
  const customer = page.getByRole("checkbox", { name: "Government" });
  await customer.check();
  await page.getByRole("checkbox", { name: "Other" }).check();
  const upload = page.locator("#dist-certificate");
  const sample = { name: "sample.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%test only\n%%EOF") };
  await upload.setInputFiles({ ...sample, name: "x".repeat(120) + ".pdf", buffer: Buffer.alloc(4000001) });
  await page.getByText("Choose a file of 4 MB or less.").waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  await resize(320, 844);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320, "Long filename overflows at 320px");
  await resize(390, 844);
  await page.getByRole("button", { name: "Remove" }).click();
  assert.equal(await upload.evaluate(el => el.files.length), 0);
  console.log("PASS  Mobile navigation, keyboard focus, jump link, validation and file removal");
  await upload.setInputFiles({ ...sample, buffer: Buffer.from("bad data") });
  await submit.click();
  await page.locator("#file-error").waitFor();
  await page.waitForFunction(() => document.activeElement?.id === "dist-certificate");
  assert.equal(emails.length, 0);
  await upload.setInputFiles(sample);
  htmlFallback = true;
  await submit.click();
  await page.getByRole("alert").filter({ hasText: /couldn’t confirm/ }).waitFor();
  assert.equal(await page.getByRole("heading", { name: "Application submitted" }).count(), 0);
  assert.equal(emails.length, 0);
  htmlFallback = false;
  await upload.setInputFiles(sample); // Choosing the file again clears the message before the next attempt.
  assert.equal(await page.getByRole("alert").filter({ hasText: /couldn’t confirm/ }).count(), 0);
  await submit.evaluate(btn => { btn.click(); btn.click(); });
  await page.getByRole("alert").filter({ hasText: /couldn’t confirm/ }).waitFor();
  assert.equal(emails.length, 1);
  assert.equal(await upload.evaluate(el => el.files[0].name), "sample.pdf");
  assert.ok(await customer.isChecked());
  assert.equal(await page.locator("#dist-companyName").inputValue(), "Example Supply");
  await submit.click();
  await page.getByRole("heading", { name: "Application submitted" }).waitFor();
  assert.equal(emails.length, 2);
  assert.equal(emails[0].id, emails[1].id);
  assert.equal(emails[1].payload.to[0], "info@tiltshieldusa.com");
  assert.match(emails[1].payload.text, /Government, Other/);
  assert.deepEqual(Buffer.from(emails[1].payload.attachments[0].content, "base64"), sample.buffer);
  await page.goto(path + "/");
  await page.locator("#distributor-form").waitFor();
  await page.locator("footer nav a[href='/#contact']").click();
  await page.waitForURL(origin + "/#contact");
  await page.locator("#contact form").waitFor();
  await page.goto(origin + "/privacy-policy");
  await page.locator("footer nav a[href='/distributors']").click();
  await page.waitForURL(path);
  assert.deepEqual(errors, []);
  console.log("PASS  Multipart bytes, 200 HTML fallback, double click, simulated rejection, retry, success, slash and cross-page navigation");
} finally {
  globalThis.fetch = originalFetch;
  await browser?.close();
  await server?.close();
  rmSync(work, { recursive: true, force: true });
}
