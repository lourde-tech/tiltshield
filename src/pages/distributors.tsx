import { useEffect } from "react";
import { Check, ArrowDown } from "lucide-react";
import { Header } from "@/components/sections/header";
import { Footer } from "@/components/sections/footer";
import { DistributorApplication } from "@/components/sections/distributor-application";

const terms = [
  <>Distributor pricing is available on approved accounts.</>,
  <>Minimum opening order is <strong className="font-semibold text-white">1,000 covers</strong>.</>,
  <>Shipping is billed to the distributor.</>,
  <>Covers come in grey, black, red, blue.</>,
];

export function DistributorsPage() {
  useEffect(() => {
    document.title = "Distributors | TiltShield";
    if (window.location.hash === "#application") document.getElementById("application")?.focus();
  }, []);

  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-full focus:bg-clinical focus:px-4 focus:py-2 focus:text-sm focus:text-white">
        Skip to content
      </a>
      <Header />
      <main id="main" className="bg-ink pb-20 pt-28 md:pb-28 md:pt-32">
        <div className="container grid items-start gap-10 lg:grid-cols-[0.9fr_1.1fr] lg:gap-16">
          <div className="mx-auto w-full min-w-0 max-w-2xl">
            <h1 className="display-lg text-white">Distributors</h1>
            <a href="#application" className="mt-3 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-cyan lg:hidden">
              Go to application <ArrowDown aria-hidden="true" className="h-4 w-4" />
            </a>
            <div className="mt-4 space-y-4 leading-7 text-coolGray/85 lg:mt-6">
              <p>TiltShield is a reusable stretch-fit cover for commercial tilt trucks. It is in use in hospitals and facilities across the US, keeping heaped loads covered and contained and helping facilities stay compliant with waste handling and infection control standards.</p>
              <p>TiltShield is available to qualified distributors across the janitorial and sanitation, foodservice packaging, restaurant equipment, and healthcare supply industries. If your customers operate commercial tilt trucks, TiltShield belongs in your catalog.</p>
            </div>
            <section aria-labelledby="terms" className="mt-8 border-t border-graphite pt-7">
              <h2 id="terms" className="font-display text-2xl font-semibold tracking-tight text-white">Distributor terms</h2>
              <ul className="mt-4 grid gap-3 text-[15px] leading-6 text-coolGray/90">
                {terms.map((term, i) => (
                  <li key={i} className="flex items-start gap-3">
                    <Check aria-hidden="true" className="mt-1 h-4 w-4 shrink-0 text-cyan" />
                    <span>{term}</span>
                  </li>
                ))}
              </ul>
              <div aria-hidden="true" className="mt-5 grid grid-cols-4 gap-2 overflow-hidden rounded-2xl bg-white px-3 py-1">
                {["gray", "black", "red", "blue"].map(color => (
                  <img key={color} alt="" width="256" height="256" loading="lazy" decoding="async"
                    className="aspect-square h-auto w-full object-contain"
                    src={"/images/tiltshield/color-" + color + "-256.webp"} />
                ))}
              </div>
            </section>
            <p className="mt-6 leading-7 text-coolGray">Apply below and we will contact you with distributor pricing and setup information.</p>
          </div>
          <div className="mx-auto w-full min-w-0 max-w-2xl">
            <DistributorApplication />
          </div>
        </div>
      </main>
      <Footer />
    </>
  );
}
