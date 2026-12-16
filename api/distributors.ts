import { createHash } from "node:crypto";
import { Buffer } from "node:buffer";
import { certificateType, FIELDS, MAX_FILE_BYTES, readApplication } from "../src/lib/distributor.js";

const DESTINATION = "info@tiltshieldusa.com";
const MAX_BODY = MAX_FILE_BYTES + 100_000;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

// Abuse limits. Vercel blocks floods before they reach this function, and a WAF rate-limit rule
// on this path adds a per-IP limit shared by every instance. These counters are the last line:
// each running instance keeps its own, and they cap how many requests and emails one address,
// and the instance as a whole, can cause. Fixed windows; when a table is full the oldest entry goes.
class Window {
  private hits = new Map<string, { count: number; ends: number }>();
  constructor(private readonly max: number, private readonly span: number, private readonly size = 10_000) {}
  allows(key: string) {
    const hit = this.hits.get(key);
    return !hit || hit.ends <= Date.now() || hit.count < this.max;
  }
  take(key: string) {
    const now = Date.now();
    const hit = this.hits.get(key);
    if (hit && hit.ends > now) { hit.count++; return; }
    this.hits.delete(key);
    // Entries are kept in the order their windows end, so expired ones sit at the front.
    for (const [old, { ends }] of this.hits) {
      if (ends > now && this.hits.size < this.size) break;
      this.hits.delete(old);
    }
    this.hits.set(key, { count: 1, ends: now + this.span });
  }
}
const attempts = new Window(10, 10 * MINUTE); // Requests from one address.
const sends = new Window(3, 24 * HOUR); // Emails for one address.
const sendsHere = new Window(10, HOUR, 1); // Emails from this instance.

// Vercel sets x-real-ip from the connection, so a client cannot choose it. IPv6 addresses are
// counted by /64, the block one connection usually controls.
function clientKey(headers: Headers) {
  const ip = (headers.get("x-real-ip") || headers.get("x-forwarded-for")?.split(",")[0] || "").trim().toLowerCase();
  if (!ip.includes(":")) return ip || "unknown";
  if (ip.includes(".")) return ip.slice(ip.lastIndexOf(":") + 1); // IPv4 written as IPv6.
  const [head, tail] = ip.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return groups.slice(0, 4).map(g => g.replace(/^0+(?=.)/, "")).join(":") + "::/64";
}

function reply(status: number, extra: Record<string, unknown> = {}) {
  return Response.json({ ok: status === 200, ...extra }, {
    status, headers: { "Cache-Control": "no-store", ...(status === 405 ? { Allow: "POST" } : {}) },
  });
}

function allowsOrigin(origin: string | null) {
  const allowed = new Set(["https://www.tiltshieldusa.com", "https://tiltshieldusa.com"]);
  if (process.env.VERCEL_URL) allowed.add("https://" + process.env.VERCEL_URL);
  if (process.env.VERCEL_BRANCH_URL) allowed.add("https://" + process.env.VERCEL_BRANCH_URL);
  if (process.env.VERCEL_ENV === "development" || process.env.NODE_ENV === "development")
    for (const host of ["localhost", "127.0.0.1"]) for (const port of [3000, 5173, 4173])
      allowed.add("http://" + host + ":" + port);
  return !!origin && allowed.has(origin);
}

// Reject mismatches. This is a file type check, not a malware scanner.
function matchesFileType(bytes: Buffer, ext: string) {
  if (ext === "pdf") return bytes.subarray(0, 5).equals(Buffer.from("%PDF-")) &&
    bytes.subarray(-1024).includes(Buffer.from("%%EOF"));
  if (ext === "png") return bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")) &&
    bytes.subarray(-12).includes(Buffer.from("IEND"));
  return bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8 &&
    bytes[2] === 0xff && bytes[bytes.length - 2] === 0xff && bytes[bytes.length - 1] === 0xd9;
}

async function handle(request: Request) {
  if (request.method !== "POST") return reply(405);
  const client = clientKey(request.headers);
  if (!attempts.allows(client)) return reply(429);
  attempts.take(client);
  if (!allowsOrigin(request.headers.get("origin"))) return reply(403);
  if (!/^multipart\/form-data\s*;/i.test(request.headers.get("content-type") ?? "")) return reply(415);
  if (Number(request.headers.get("content-length")) > MAX_BODY) return reply(413);
  const data = await request.formData().catch(() => null);
  if (!data || data.get("_honey")) return reply(400);
  const allowed = new Set<string>([...FIELDS.map(f => f.key), "_honey", "customerTypes", "certificate"]);
  for (const key of data.keys()) if (!allowed.has(key)) return reply(400);
  const { errors, values, customers, file } = readApplication(data);
  if (file && file.size > MAX_FILE_BYTES) return reply(413, { errors });
  if (!file || Object.keys(errors).length) return reply(422, { errors });
  const type = certificateType(file);
  const bytes = Buffer.from(await file.arrayBuffer());
  if (!type || !matchesFileType(bytes, type.ext))
    return reply(422, { errors: { certificate: "The file does not match its format. Choose another copy." } });

  const key = process.env.RESEND_API_KEY?.trim();
  const from = process.env.DISTRIBUTOR_FROM?.trim();
  if (!key || !from) return reply(503);
  // Counted before sending, so a burst of parallel requests cannot all get through.
  if (!sends.allows(client) || !sendsHere.allows("all")) return reply(429);
  sends.take(client);
  sendsHere.take("all");

  const message = {
    from, to: [DESTINATION], reply_to: values.email,
    subject: "New TiltShield distributor application",
    text: [
      "Distributor Application", "",
      ...FIELDS.map(f => f.label + ": " + (values[f.key] || "Not provided")),
      "Customers supplied: " + (customers.join(", ") || "Not provided"),
      "", "Resale certificate attached. Treat all applicant files as untrusted.",
    ].join("\n"),
    attachments: [{ filename: "resale-certificate." + type.ext, content: bytes.toString("base64") }],
  };
  const body = JSON.stringify(message);
  const id = createHash("sha256").update(body).digest("hex");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST", signal: AbortSignal.timeout(15_000), body,
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json",
      "Idempotency-Key": "tiltshield-distributor/" + id },
  });
  if (!res.ok) return reply(res.status === 429 ? 429 : 502);
  const result = await res.json() as { id?: unknown };
  return typeof result?.id === "string" && result.id.trim() ? reply(200) : reply(502);
}

export default {
  async fetch(request: Request) {
    try { return await handle(request); }
    catch { return reply(502); } // No applicant data, secrets or raw provider errors in logs or replies.
  },
};
