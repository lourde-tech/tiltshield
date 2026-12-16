import { useEffect, useRef, useState, type FormEvent } from "react";
import { Upload, FileCheck2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CoveredContainerIcon } from "@/components/ui/tiltshield-icons";
import {
  CUSTOMERS, FIELDS, FILE_ACCEPT, FILE_HINT, fileIssue, readApplication,
  type Errors, type Field, type Key,
} from "@/lib/distributor";

const star = <span className="text-cyan" aria-hidden="true"> *</span>;
const errorClass = "mt-1.5 text-sm leading-5 text-red-300";
const applicationId = (key: Key) => "dist-" + key;

function TextField({ field, issue, clear }: { field: Field; issue?: string; clear: () => void }) {
  const { key, label, required, auto, limit } = field;
  const id = applicationId(key);
  return (
    // Paired fields share label, control and error rows so controls stay aligned when a
    // label wraps. The pair grid has no row gap from sm up; each cell's bottom padding
    // (none on the final pair) restores the contact form's gap-5 rhythm.
    <div className={key === "annualCovers" ? "min-w-0" :
      "min-w-0 sm:row-span-3 sm:grid sm:grid-rows-subgrid sm:gap-y-0 sm:pb-5 sm:[&:nth-last-child(-n+2)]:pb-0"}>
      <label className="field-label self-end text-coolGray" htmlFor={id}>{label}{required && star}</label>
      <Input id={id} name={key} autoComplete={auto} required={required} maxLength={limit}
        type={key === "email" ? "email" : key === "phone" ? "tel" : "text"}
        inputMode={key === "annualCovers" ? "numeric" : key === "website" ? "url" : undefined}
        aria-invalid={!!issue} aria-describedby={issue ? id + "-error" : undefined}
        onChange={clear} className="max-sm:!text-base aria-[invalid=true]:border-red-300" />
      {issue && <p id={id + "-error"} className={errorClass}>{issue}</p>}
    </div>
  );
}

export function DistributorApplication() {
  const [status, setStatus] = useState<"idle" | "busy" | "done">("idle");
  const [errors, setErrors] = useState<Errors>({});
  const [problem, setProblem] = useState("");
  const [filename, setFilename] = useState("");
  const lock = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const success = useRef<HTMLHeadingElement>(null);
  const busy = status === "busy";
  useEffect(() => { if (status === "done") success.current?.focus(); }, [status]);

  function clear(key: Key) {
    if (errors[key]) setErrors(prev => ({ ...prev, [key]: undefined }));
    if (problem) setProblem("");
  }

  function invalid(next: Errors) {
    setErrors(next);
    requestAnimationFrame(() => {
      const control = document.querySelector<HTMLElement>("#distributor-form [aria-invalid=true]");
      control?.focus();
      control?.scrollIntoView({ block: "center" });
    });
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (lock.current) return;
    const form = e.currentTarget;
    const data = new FormData(form);
    const checked = readApplication(data);
    setProblem("");
    if (Object.keys(checked.errors).length) return invalid(checked.errors);
    lock.current = true;
    setErrors({});
    setStatus("busy");
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 30_000);
    try {
      const res = await fetch("/api/distributors", {
        method: "POST", body: data, headers: { Accept: "application/json" }, signal: controller.signal,
      });
      const result = await res.json().catch(() => null);
      if (res.ok && result?.ok === true) {
        form.reset();
        setFilename("");
        setStatus("done");
        return;
      }
      if (res.status === 413) invalid({ certificate: "Choose a file of 4 MB or less." });
      else if (res.status === 422 && result?.errors && Object.keys(result.errors).length) invalid(result.errors);
      else if (res.status === 429) setProblem("Too many attempts. Please wait a few minutes and try again.");
      else setProblem("We couldn’t confirm your application. Please try again.");
      setStatus("idle");
    } catch {
      setProblem("We couldn’t confirm your application. Check your connection and try again.");
      setStatus("idle");
    } finally {
      window.clearTimeout(timeout);
      lock.current = false;
    }
  }

  return (
    <section aria-labelledby="application" className="rounded-[2rem] border border-graphite bg-panel/70 p-2">
      <div className="rounded-[calc(2rem-0.5rem)] border border-white/5 bg-navy/60 px-4 py-6 sm:p-6 md:p-9">
        {status === "done" ? (
          <div role="status" className="flex min-h-80 flex-col items-center justify-center text-center">
            <CoveredContainerIcon aria-hidden="true" className="h-10 w-10 text-cyan" />
            <h2 id="application" ref={success} tabIndex={-1} className="mt-5 font-display text-2xl font-semibold text-white">Application submitted</h2>
            <p className="mt-3 max-w-sm leading-7 text-coolGray">Thank you. Our team will review your application and contact you about distributor pricing and setup.</p>
          </div>
        ) : (
          <>
            <h2 id="application" tabIndex={-1} className="font-display text-2xl font-semibold tracking-tight text-white sm:text-3xl">
              Distributor Application
            </h2>
            <p className="mt-2 flex flex-wrap justify-between gap-x-3 text-sm leading-6 text-coolGray/80">
              Have your resale certificate ready.{" "}
              <span className="whitespace-nowrap"><span className="text-cyan">*</span> Required</span>
            </p>
            <form id="distributor-form" onSubmit={submit} aria-labelledby="application" aria-busy={busy}
              method="post" action="/api/distributors" encType="multipart/form-data" noValidate className="mt-7 grid gap-5">
              <input className="hidden" name="_honey" tabIndex={-1} autoComplete="off" aria-hidden="true" />
              <fieldset disabled={busy} className="grid min-w-0 gap-5">
                <div className="grid min-w-0 gap-x-5 gap-y-5 sm:grid-cols-2 sm:gap-y-0">
                  {FIELDS.slice(0, 8).map(f => <TextField key={f.key} field={f} issue={errors[f.key]} clear={() => clear(f.key)} />)}
                </div>
                <fieldset className="min-w-0 border-t border-graphite pt-2">
                  <legend className="float-left mb-2 mt-3 w-full text-[15px] font-medium leading-6 text-white">
                    What kinds of customers do you supply? <span className="font-normal text-coolGray/80">Check all that apply:</span>
                  </legend>
                  <div className="clear-both grid gap-x-3 sm:grid-cols-2">
                    {CUSTOMERS.map(name => (
                      <label key={name} className="flex min-h-11 cursor-pointer items-center gap-2.5 py-1 text-sm leading-5 text-coolGray">
                        <input type="checkbox" className="h-[18px] w-[18px] shrink-0 accent-clinical [color-scheme:dark]"
                          name="customerTypes" value={name} onChange={() => clear("customerTypes")}
                          aria-invalid={!!errors.customerTypes} aria-describedby={errors.customerTypes ? "customers-error" : undefined} />
                        {name}
                      </label>
                    ))}
                  </div>
                  {errors.customerTypes && <p className={errorClass} id="customers-error">{errors.customerTypes}</p>}
                </fieldset>
                <TextField field={FIELDS[8]} issue={errors.annualCovers} clear={() => clear("annualCovers")} />
                <div className="min-w-0">
                  <label htmlFor="dist-certificate" className="field-label text-coolGray">Upload your resale certificate{star}</label>
                  <div className="relative flex min-h-20 min-w-0 items-center gap-3 rounded-xl border border-dashed border-cyan/50 bg-white/[0.04] px-4 py-3 focus-within:ring-2 focus-within:ring-cyan">
                    {filename && !errors.certificate ? <FileCheck2 aria-hidden="true" className="h-5 w-5 shrink-0 text-cyan" /> :
                      <Upload aria-hidden="true" className="h-5 w-5 shrink-0 text-cyan" />}
                    <div className="min-w-0 text-sm leading-6">
                      <span className="font-medium text-white">{filename ? "Replace file" : "Choose file"}</span>
                      <p id="file-hint" className="text-coolGray/80">{FILE_HINT}</p>
                    </div>
                    <input ref={fileInput} type="file" required accept={FILE_ACCEPT} id="dist-certificate" name="certificate"
                      aria-invalid={!!errors.certificate} aria-describedby={errors.certificate ? "file-hint file-error" : "file-hint"}
                      className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                      onChange={e => {
                        const file = e.currentTarget.files?.[0];
                        setFilename(file?.name ?? "");
                        setErrors(prev => ({ ...prev, certificate: fileIssue(file) }));
                        setProblem("");
                      }} />
                  </div>
                  {filename && <div className="mt-1 flex min-w-0 items-center justify-between gap-3 text-sm text-coolGray">
                    <span aria-live="polite" className="min-w-0 [overflow-wrap:anywhere]">{filename}</span>
                    <button type="button" className="min-h-11 shrink-0 text-cyan hover:underline" onClick={() => {
                      if (fileInput.current) { fileInput.current.value = ""; fileInput.current.focus(); }
                      setFilename(""); clear("certificate");
                    }}>Remove</button>
                  </div>}
                  {errors.certificate && <p id="file-error" role="alert" className={errorClass}>{errors.certificate}</p>}
                </div>
              </fieldset>
              <p className="text-sm leading-6 text-coolGray/80">
                Your application and certificate will be emailed to TiltShield.{" "}
                <a href="/privacy-policy" target="_blank" rel="noopener noreferrer" className="text-cyan hover:underline">Privacy Policy<span className="sr-only"> (opens in a new tab)</span></a>
              </p>
              {problem && <p role="alert" className="text-sm leading-6 text-red-300">
                {problem} For help, contact{" "}
                <a className="underline [overflow-wrap:anywhere]" href="mailto:info@tiltshieldusa.com">info@tiltshieldusa.com</a>.
              </p>}
              <Button type="submit" size="lg" disabled={busy} className="w-full max-sm:px-4 sm:w-auto sm:justify-self-start">
                {busy ? "Submitting…" : "Submit application"}
              </Button>
              <span className="sr-only" role="status">{busy ? "Submitting your application" : ""}</span>
            </form>
          </>
        )}
      </div>
    </section>
  );
}
