// DUMMY DATA: every company below is fictional. Replace with real customers (and real logo files) before publishing.
const COMPANIES = ['Tana Logistics', 'Savannah Grain Co.', 'Mara Health Group', 'Lakeview Schools', 'Nyota Telecom', 'Rift Valley Dairies', 'Kilimani Freight'];

const GLYPHS = [
  <circle key="a" cx="12" cy="12" r="8" />,
  <rect key="b" x="5" y="5" width="14" height="14" rx="3" transform="rotate(45 12 12)" />,
  <path key="c" d="M12 3 21 20H3z" />,
  <path key="d" d="M12 2.5 20 7v10l-8 4.5L4 17V7z" />,
  <path key="e" d="M4 18V9l5 4V6l5 5V4l6 6v8z" />,
  <path key="f" d="M12 21C6 16 4 12 4 9a5 5 0 0 1 8-3 5 5 0 0 1 8 3c0 3-2 7-8 12z" />,
  <path key="g" d="M3 7h12v4H3zM9 13h12v4H9z" />,
];

export const Mark = ({ n, className = 'size-5' }: { n: number; className?: string }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden className={className}>{GLYPHS[n % GLYPHS.length]}</svg>
);

/** Slow, pausable logo marquee. The second copy is hidden from assistive tech; motion stops under reduced-motion. */
export function Logos() {
  const row = (hidden: boolean) => (
    <ul className="flex shrink-0 items-center gap-14 pr-14" aria-hidden={hidden || undefined}>
      {COMPANIES.map((c, i) => (
        <li key={c} className="flex items-center gap-2.5 whitespace-nowrap text-[15px] font-semibold tracking-tight text-muted-foreground/80 transition hover:text-foreground"><Mark n={i} />{c}</li>
      ))}
    </ul>
  );
  return (
    <section aria-label="Customers" className="border-y border-border">
      <div className="mx-auto max-w-6xl px-5 py-10 sm:px-8">
        <p className="mb-7 font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground">Trusted by finance and HR teams at</p>
        <div className="marquee overflow-hidden">
          <div className="marquee-track flex w-max">{row(false)}{row(true)}</div>
        </div>
      </div>
    </section>
  );
}
