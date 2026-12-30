import { ArrowRight, CheckCircle, Circle, Laptop, ListChecks, Receipt, Scales, X } from '@phosphor-icons/react/dist/ssr';
import type { ReactNode } from 'react';
import { ControlsTabs } from '@/components/ControlsTabs';
import { CopyChip } from '@/components/CopyChip';
import { LeadForm } from '@/components/LeadForm';
import { Logos } from '@/components/Logos';
import { Reveal } from '@/components/Reveal';
import { RunPreview } from '@/components/RunPreview';
import { StickyCta } from '@/components/StickyCta';
import { Testimonials } from '@/components/Testimonials';
import { ThemeToggle } from '@/components/ThemeToggle';

const APP = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:5173';

const Brand = () => (
  <a href="#top" className="flex items-center gap-2.5">
    <span className="grid size-7 place-items-center rounded-lg bg-gradient-to-br from-primary to-sky font-mono text-[13px] font-semibold text-primary-foreground">K</span>
    <span className="text-[14px] font-semibold tracking-tight">Kenya HRMS</span>
  </a>
);

const btn = 'inline-flex h-11 items-center justify-center gap-2 rounded-lg px-5 text-[14px] font-medium transition active:-translate-y-px active:scale-[0.98]';
const primary = `${btn} bg-primary text-primary-foreground hover:opacity-90`;
const secondary = `${btn} border border-border bg-card hover:bg-muted`;
const eyebrow = 'font-mono text-[11px] uppercase tracking-[0.14em] text-primary';
const h2 = 'mt-3 max-w-[22ch] text-3xl font-semibold tracking-tight md:text-4xl';

const PAINS = [
  ['One person can prepare, approve and pay', 'In a spreadsheet and a bank portal, nothing stops the same login from doing all three.'],
  ['A re-sent file pays people twice', 'When a bank rejects some lines, the usual fix is to resend the whole file and hope.'],
  ['Rates live in a formula nobody owns', 'A change to NSSF or PAYE bands means editing cells, and old months quietly change with them.'],
];

const STEPS = [
  ['Prepare', 'Payroll is computed from contracts and the statutory rules in force for the pay month.'],
  ['Approve', 'A checker and an approver sign the locked run, each leaving a signature on the record.'],
  ['Disburse', 'A sealed bank file goes out. Settlement results come back and are reconciled line by line.'],
  ['Release', 'Payslips reach employees only once the run is settled. Failed lines are retried separately.'],
];

const COMPARE: [string, string, string][] = [
  ['Who can approve a run', 'Whoever has the file', 'Two named signers, never the preparer'],
  ['Changes after approval', 'Silent edits possible', 'Locked, and a changed file is rejected'],
  ['Bank rejects a line', 'Resend and hope', 'Retry only that line, paid lines locked out'],
  ['Statutory rates', 'Formulas in cells', 'Dated versions, approved by a second person'],
  ['Audit trail', 'File history, if kept', 'Every action logged and hash-chained'],
];

const RULES: [string, string][] = [['NSSF', 'Tiered, on pensionable pay'], ['SHIF', '2.75% of gross'], ['Housing levy', '1.5%, matched by employer'], ['PAYE', 'Banded, with personal and insurance relief'], ['NITA', 'Employer levy'], ['P9A', 'PDF and CSV for each employee']];

const FAQ: [string, string][] = [
  ['Can the person who prepares payroll also approve it?', 'No. The system blocks a user from signing a batch they created, and original batches need both a checker and an approver. This holds even if someone calls the API directly.'],
  ['What happens when a bank rejects some payments?', 'The batch moves to partially settled. You correct the failed lines and create a retry batch that contains only those lines, signed by an approver. A line that was paid cannot enter another batch.'],
  ['How do you keep statutory rates current?', 'Rates and bands are versions with an effective date. When a circular changes a rate, one person drafts the new version and a different person approves it. Past months keep the rules that applied then.'],
  ['Do employees see payslips before the money is out?', 'No. Payslips are released only once the run is settled. An administrator can release early, but only with a recorded reason.'],
  ['What does the walkthrough involve?', 'Thirty minutes on a demo company. We take a run from draft to settlement, including a failed payment and its retry, and answer questions about your own setup.'],
];

const Tile = ({ icon: Icon, title, body, children, className = '', tone = 'bg-tint text-primary' }: { tone?: string; icon: typeof Receipt; title: string; body: string; children: ReactNode; className?: string }) => (
  <div className={`flex h-full flex-col rounded-2xl border border-border bg-card p-6 transition hover:-translate-y-0.5 hover:border-primary/40 sm:p-7 ${className}`}>
    <div className="mb-6 flex-1 rounded-xl border border-border bg-background/60 p-4">{children}</div>
    <div className="flex items-center gap-2.5"><span className={`grid size-8 place-items-center rounded-lg ${tone}`}><Icon size={17} /></span><h3 className="font-semibold tracking-tight">{title}</h3></div>
    <p className="mt-2 max-w-[44ch] text-[14px] leading-relaxed text-muted-foreground">{body}</p>
  </div>
);

export default function Page() {
  return (
    <main id="top">
      <header className="sticky top-0 z-30 border-b border-border/70 bg-background/80 backdrop-blur-md">
        <nav className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-5 sm:px-8" aria-label="Primary">
          <Brand />
          <div className="hidden items-center gap-7 text-[13px] text-muted-foreground lg:flex">
            <a href="#controls" className="hover:text-foreground">Controls</a><a href="#flow" className="hover:text-foreground">How it works</a><a href="#compare" className="hover:text-foreground">Compare</a><a href="#customers" className="hover:text-foreground">Customers</a><a href="#faq" className="hover:text-foreground">FAQ</a>
          </div>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <a href={APP} className="hidden h-9 items-center rounded-lg px-3 text-[13px] font-medium text-muted-foreground hover:text-foreground sm:inline-flex">Sign in</a>
            <a href="#demo" className="inline-flex h-9 items-center rounded-lg bg-primary px-3.5 text-[13px] font-medium text-primary-foreground transition hover:opacity-90 active:scale-[0.98]">Book a demo</a>
          </div>
        </nav>
      </header>

      {/* Hero */}
      <div className="relative isolate">
      <div aria-hidden className="wash pointer-events-none absolute inset-0 -z-20" />
      <div aria-hidden className="dots pointer-events-none absolute inset-0 -z-10" />
      <section id="hero" className="mx-auto grid min-h-[calc(100dvh-3.5rem)] max-w-6xl items-center gap-14 px-5 py-16 sm:px-8 lg:grid-cols-[1.05fr_1fr] lg:py-0">
        <div>
          <p className={`mb-5 ${eyebrow}`}>Payroll control for Kenya</p>
          <h1 className="max-w-[16ch] text-4xl font-semibold leading-[1.05] tracking-tighter md:text-5xl">Every shilling paid <span className="rainbow-text">once</span>, approved twice, and on the record.</h1>
          <p className="mt-6 max-w-[52ch] text-base leading-relaxed text-muted-foreground">Run monthly payroll with two-person approval, tamper-evident bank files and statutory deductions that follow the rules in force on the pay date. When a bank rejects a payment, you retry that line and nothing else.</p>
          <div className="mt-9 flex flex-wrap items-center gap-3">
            <a href="#demo" className={primary}>Book a 30-minute walkthrough <ArrowRight size={16} weight="bold" /></a>
            <a href={APP} className={secondary}>Try the live demo</a>
          </div>
          <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-[12.5px] text-muted-foreground">
            {['Demo accounts ready to sign in', 'Walkthrough on a demo company', 'No card, no commitment'].map((t) => <li key={t} className="flex items-center gap-1.5"><CheckCircle size={15} weight="fill" className="text-primary" />{t}</li>)}
          </ul>
          <div className="mt-6 flex flex-wrap gap-2"><CopyChip label="demo email" value="preparer@demo.ke" /><CopyChip label="password" value="Passw0rd!" /></div>
        </div>
        <div className="pb-6 lg:pb-0"><RunPreview /></div>
      </section>
      </div>
      <Logos />

      {/* Problem */}
      <section className="border-t border-border bg-sun-bg/50 py-24">
        <div className="mx-auto grid max-w-6xl gap-12 px-5 sm:px-8 lg:grid-cols-[1fr_1.5fr]">
          <Reveal><p className={eyebrow}>The risk today</p><h2 className={h2}>Payroll day should not depend on trust alone</h2></Reveal>
          <ul className="divide-y divide-border border-y border-border">
            {PAINS.map(([t, b], i) => (
              <Reveal key={t} index={i}><li className="grid gap-1 py-6 sm:grid-cols-[1fr_1.2fr] sm:gap-10"><h3 className="font-semibold tracking-tight">{t}</h3><p className="leading-relaxed text-muted-foreground">{b}</p></li></Reveal>))}
          </ul>
        </div>
      </section>

      {/* Controls: pick a control, see the record it leaves */}
      <section id="controls" className="mx-auto max-w-6xl px-5 py-24 sm:px-8">
        <Reveal><p className={eyebrow}>Controls</p><h2 className={h2}>Built so one mistake cannot move money</h2></Reveal>
        <ControlsTabs />
        <Reveal><div className="mt-10"><a href="#demo" className={primary}>See these controls on a live run <ArrowRight size={16} weight="bold" /></a></div></Reveal>
      </section>

      {/* Flow */}
      <section id="flow" className="border-y border-border bg-sky-bg/50 py-24">
        <div className="mx-auto grid max-w-6xl gap-12 px-5 sm:px-8 lg:grid-cols-[1fr_1.4fr]">
          <Reveal><p className={eyebrow}>How it works</p><h2 className={`${h2} max-w-[16ch]`}>From draft to payslip, in four stages</h2><p className="mt-5 max-w-[42ch] leading-relaxed text-muted-foreground">Each stage locks the one before it. Nothing earlier can be edited once it has been signed.</p></Reveal>
          <ol>
            {STEPS.map(([t, b], i) => (
              <Reveal key={t} index={i}>
                <li className="relative grid grid-cols-[2.5rem_1fr] gap-5 pb-10 last:pb-0">
                  {i < STEPS.length - 1 && <span aria-hidden className="absolute left-[19px] top-10 h-[calc(100%-2.5rem)] w-px bg-border" />}
                  <span className={`grid size-10 place-items-center rounded-full font-mono text-[13px] font-semibold ${['bg-tint text-primary','bg-sky-bg text-sky-fg','bg-sun-bg text-sun-fg','bg-primary text-primary-foreground'][i]}`}>{i + 1}</span>
                  <div className="pt-1.5"><h3 className="font-semibold tracking-tight">{t}</h3><p className="mt-1 max-w-[52ch] leading-relaxed text-muted-foreground">{b}</p></div>
                </li>
              </Reveal>))}
          </ol>
        </div>
      </section>

      {/* Comparison */}
      <section id="compare" className="mx-auto max-w-6xl px-5 py-24 sm:px-8">
        <Reveal><p className={eyebrow}>Compare</p><h2 className={h2}>Spreadsheet and bank portal, or Kenya HRMS</h2></Reveal>
        <Reveal>
          <div className="mt-12 overflow-x-auto rounded-2xl border border-border bg-card">
            <table className="w-full min-w-[560px] border-collapse text-left text-[14px]">
              <thead><tr className="border-b border-border text-[12px] uppercase tracking-[0.06em] text-muted-foreground"><th className="px-5 py-4 font-medium" /><th className="px-5 py-4 font-medium">Spreadsheet</th><th className="px-5 py-4 font-medium text-primary">Kenya HRMS</th></tr></thead>
              <tbody className="divide-y divide-border">
                {COMPARE.map(([k, a, b]) => (
                  <tr key={k}><th scope="row" className="px-5 py-4 font-medium">{k}</th>
                    <td className="px-5 py-4 text-muted-foreground"><span className="flex items-start gap-2"><X size={15} className="mt-0.5 shrink-0 text-bad-fg" />{a}</span></td>
                    <td className="px-5 py-4"><span className="flex items-start gap-2"><CheckCircle size={15} weight="fill" className="mt-0.5 shrink-0 text-primary" />{b}</span></td></tr>))}
              </tbody>
            </table>
          </div>
        </Reveal>
      </section>

      {/* Statutory */}
      <section id="statutory" className="border-y border-border bg-tint/60 py-24">
        <div className="mx-auto grid max-w-6xl gap-12 px-5 sm:px-8 lg:grid-cols-[1.4fr_1fr]">
          <Reveal>
            <div className="rounded-2xl border border-border bg-card px-6 py-2 shadow-[0_30px_60px_-34px_rgb(var(--shadow)/0.22)]">
              <ul className="divide-y divide-border">{RULES.map(([k, v]) => <li key={k} className="flex items-center justify-between gap-4 py-3.5"><span className="font-mono text-[13px] font-medium">{k}</span><span className="text-right text-[13px] text-muted-foreground">{v}</span></li>)}</ul>
            </div>
          </Reveal>
          <Reveal index={1}>
            <span className="grid size-10 place-items-center rounded-xl border border-border bg-card text-primary"><Scales size={20} /></span>
            <h2 className="mt-5 max-w-[18ch] text-3xl font-semibold tracking-tight md:text-4xl">Rules that change on a date, not in the code</h2>
            <p className="mt-5 max-w-[46ch] leading-relaxed text-muted-foreground">Rates and bands are stored as versions with an effective date. A new circular becomes a new version, approved by a second person. Re-running an old month uses the rules that applied then.</p>
            <p className="mt-4 text-[12px] leading-relaxed text-muted-foreground">Confirm current rates against the latest KRA, SHA, NSSF and housing levy notices before going live.</p>
          </Reveal>
        </div>
      </section>

      {/* Modules: bento */}
      <section id="modules" className="mx-auto max-w-6xl px-5 py-24 sm:px-8">
        <Reveal><p className={eyebrow}>Beyond payroll</p><h2 className={h2}>Onboarding and assets, tied to pay</h2></Reveal>
        <div className="mt-12 grid gap-5 md:grid-cols-[1.15fr_1fr]">
          <Reveal className="md:row-span-2">
            <Tile tone="bg-tint text-primary" icon={ListChecks} title="Onboarding checklists" body="Line managers tick items off for each new hire. Every tick records who checked it and when.">
              <ul className="space-y-3">
                {([[true, 'Signed contract', 'Line manager, 09:14'], [true, 'Laptop issued', 'IT, 09:40'], [true, 'Bank details verified', 'HR, 11:02'], [false, 'Induction session', 'Due Friday']] as [boolean, string, string][]).map(([done, t, who]) => (
                  <li key={t} className={`relative flex items-center gap-3 overflow-hidden rounded-lg px-2 py-1.5 ${done ? '' : 'sheen'}`}>
                    {done ? <CheckCircle size={20} weight="fill" className="shrink-0 text-primary" /> : <Circle size={20} className="shrink-0 text-muted-foreground" />}
                    <span className={`flex-1 text-[13px] ${done ? 'text-muted-foreground line-through decoration-border' : 'font-medium'}`}>{t}</span><span className="font-mono text-[11px] text-muted-foreground">{who}</span>
                  </li>))}
              </ul>
            </Tile>
          </Reveal>
          <Reveal index={1}>
            <Tile tone="bg-sun-bg text-sun-fg" icon={Laptop} title="Asset tracking and clearance" body="An unreturned item blocks clearance and shows up in final pay.">
              <ul className="divide-y divide-border text-[13px]">
                {([['Laptop L-0042', 'Returned', 'good'], ['Phone P-0017', 'Outstanding', 'warn']] as [string, string, string][]).map(([a, st, tn]) => (
                  <li key={a} className="flex items-center justify-between py-2.5 first:pt-0 last:pb-0"><span className="font-mono text-[12px]">{a}</span><span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${tn === 'good' ? 'bg-good-bg text-good-fg' : 'bg-warn-bg text-warn-fg'}`}>{st}</span></li>))}
              </ul>
            </Tile>
          </Reveal>
          <Reveal index={2}>
            <Tile tone="bg-sky-bg text-sky-fg" icon={Receipt} title="Payslips and P9A" body="Employees see payslips once a run settles. HR exports P9A as PDF or CSV.">
              <dl className="space-y-2 font-mono text-[12.5px]">
                <div className="flex justify-between"><dt className="text-muted-foreground">Gross</dt><dd>100,000.00</dd></div>
                <div className="flex justify-between"><dt className="text-muted-foreground">Deductions</dt><dd>29,558.35</dd></div>
                <div className="flex justify-between border-t border-border pt-2 text-[14px] font-medium text-primary"><dt>Net</dt><dd>70,441.65</dd></div>
              </dl>
            </Tile>
          </Reveal>
        </div>
      </section>

      <Testimonials />

      {/* FAQ: answers the objections a buyer raises before booking */}
      <section id="faq" className="border-t border-border bg-muted/40 py-24">
        <div className="mx-auto grid max-w-6xl gap-12 px-5 sm:px-8 lg:grid-cols-[1fr_1.6fr]">
          <Reveal><p className={eyebrow}>Questions</p><h2 className={h2}>What finance and HR ask before they book</h2></Reveal>
          <div className="divide-y divide-border border-y border-border">
            {FAQ.map(([q, a]) => (
              <details key={q} className="group py-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-6 font-medium tracking-tight [&::-webkit-details-marker]:hidden">{q}<span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full border border-border font-mono text-[14px] text-muted-foreground transition group-open:rotate-45">+</span></summary>
                <p className="mt-3 max-w-[60ch] leading-relaxed text-muted-foreground">{a}</p>
              </details>))}
          </div>
        </div>
      </section>

      {/* Manifesto band with repeat CTAs */}
      <section className="relative isolate overflow-hidden border-t border-border">
        <div aria-hidden className="dots pointer-events-none absolute inset-0 -z-10" />
        <div className="mx-auto max-w-6xl px-5 py-24 sm:px-8">
          <Reveal>
            <p className="max-w-[26ch] text-3xl font-semibold leading-[1.15] tracking-tight md:text-5xl">Payroll is where a quiet mistake costs real money. <span className="text-muted-foreground">Make it impossible to make quietly.</span></p>
            <div className="mt-9 flex flex-wrap gap-3"><a href="#demo" className={primary}>Book a walkthrough <ArrowRight size={16} weight="bold" /></a><a href={APP} className={secondary}>Try the live demo</a></div>
          </Reveal>
        </div>
      </section>

      {/* Demo request */}
      <section id="demo" className="mx-auto max-w-6xl scroll-mt-14 px-5 py-24 sm:px-8">
        <div className="grid items-start gap-12 lg:grid-cols-[1fr_1.05fr] lg:gap-20">
          <Reveal>
            <p className={eyebrow}>Book a demo</p>
            <h2 className="mt-3 max-w-[18ch] text-3xl font-semibold tracking-tight md:text-4xl">See a run go from draft to settled, with a failure in the middle</h2>
            <ul className="mt-8 space-y-4">
              {['We approve a payroll run with two signers, in the order the system requires.', 'We reject a payment at the bank and retry only that line.', 'We open the audit trail and the P9A for one employee.'].map((t) => (
                <li key={t} className="flex gap-3 leading-relaxed text-muted-foreground"><CheckCircle size={20} weight="fill" className="mt-0.5 shrink-0 text-primary" />{t}</li>))}
            </ul>
            <p className="mt-8 text-[14px] text-muted-foreground">Prefer to look around first? <a href={APP} className="font-medium text-primary underline-offset-4 hover:underline">Open the live demo</a> and sign in with a demo account.</p>
          </Reveal>
          <Reveal index={1}><LeadForm /></Reveal>
        </div>
      </section>

      <footer className="border-t border-border pb-24 md:pb-0">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 px-5 py-8 text-[12px] text-muted-foreground sm:flex-row sm:items-center sm:px-8">
          <Brand /><p>Payroll, onboarding and asset management for Kenyan employers.</p>
        </div>
      </footer>
      <StickyCta heroId="hero" formId="demo" />
    </main>
  );
}
