// One contract for the form, the API and the plain-text email.
export const MAX_FILE_BYTES = 4_000_000;
export const FILE_HINT = "One PDF, JPG or PNG, up to 4 MB.";
export const FILE_ACCEPT = ".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png";
export const CUSTOMERS = [
  "Hospitals and healthcare", "Schools and K-12", "Colleges and universities",
  "Restaurants and foodservice", "Hotels", "Stadiums and arenas", "Government", "Other",
] as const;

export const FIELDS = [
  { key: "companyName", label: "Company name", required: true, auto: "organization", limit: 160 },
  { key: "contactName", label: "Contact name", required: true, auto: "name", limit: 120 },
  { key: "title", label: "Your title", required: false, auto: "organization-title", limit: 120 },
  { key: "email", label: "Email", required: true, auto: "email", limit: 254 },
  { key: "phone", label: "Phone", required: true, auto: "tel", limit: 50 },
  { key: "website", label: "Company website", required: false, auto: "url", limit: 512 },
  { key: "cityState", label: "City and state", required: true, auto: "off", limit: 160 },
  { key: "territory", label: "Territory you serve (states or region)", required: false, auto: "off", limit: 250 },
  { key: "annualCovers", label: "Estimated number of covers per year", required: false, auto: "off", limit: 16 },
] as const;

export type Field = (typeof FIELDS)[number];
export type Key = Field["key"] | "customerTypes" | "certificate";
export type Errors = Partial<Record<Key, string>>;

export function certificateType(file: File) {
  const suffix = /\.(pdf|jpe?g|png)$/i.exec(file.name)?.[1].toLowerCase();
  if (suffix === "pdf") return { ext: "pdf", mime: "application/pdf" };
  if (suffix === "jpg" || suffix === "jpeg") return { ext: "jpg", mime: "image/jpeg" };
  if (suffix === "png") return { ext: "png", mime: "image/png" };
  return null;
}

export function fileIssue(file?: File | null) {
  if (!file || !file.name) return "Choose your resale certificate.";
  if (!file.size) return "This file is empty. Choose another file.";
  if (file.size > MAX_FILE_BYTES) return "Choose a file of 4 MB or less.";
  const type = certificateType(file);
  if (!type || (file.type && file.type !== type.mime && file.type !== "application/octet-stream"))
    return "Choose a PDF, JPG or PNG file.";
}

function websiteOK(raw: string) {
  if (/\s|\\/.test(raw) || (/^[a-z]+:/i.test(raw) && !/^https?:\/\//i.test(raw))) return false;
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : "https://" + raw);
    return !url.username && !url.password && /^[^.]+(?:\.[^.]+)+$/.test(url.hostname);
  } catch { return false; }
}

export function readApplication(data: FormData) {
  const errors: Errors = {};
  const values = {} as Record<Field["key"], string>;
  for (const { key, label, required, limit } of FIELDS) {
    const items = data.getAll(key);
    const raw = items[0] ?? "";
    const value = typeof raw === "string" ? raw.trim() : "";
    values[key] = value;
    if (items.length > 1 || typeof raw !== "string" || /[\p{Cc}\u2028\u2029]/u.test(raw))
      errors[key] = "Enter one line of text.";
    else if (required && !value) errors[key] = label + " is required.";
    else if (value.length > limit) errors[key] = "Use " + limit + " characters or fewer.";
    else if (key === "email" && !/^[a-z\d.!#$%&'*+/=?^_{}|~\x60-]+@[a-z\d-]+(?:\.[a-z\d-]+)+$/i.test(value))
      errors[key] = "Enter a valid email address.";
    else if (key === "phone" && !/^\+?[\d\s().-]+(?:\s*(?:x|ext\.?)\s*\d{1,8})?$/i.test(value))
      errors[key] = "Enter a valid phone number.";
    else if (key === "phone" && value.replace(/\D/g, "").length < 7)
      errors[key] = "Include at least seven digits.";
    else if (key === "website" && value && !websiteOK(value))
      errors[key] = "Enter a website such as example.com.";
    else if (key === "annualCovers" && value) {
      if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(value)) errors[key] = "Enter a whole number of covers.";
      else values[key] = value.replace(/,/g, "");
    }
  }

  const selected = data.getAll("customerTypes");
  const customers = CUSTOMERS.filter((name) => selected.includes(name));
  if (selected.length !== customers.length) errors.customerTypes = "Check your customer selections.";

  const files = data.getAll("certificate");
  const file = files.length === 1 && typeof files[0] !== "string" ? files[0] : null;
  const message = fileIssue(file);
  if (message) errors.certificate = message;
  return { errors, values, customers, file };
}
