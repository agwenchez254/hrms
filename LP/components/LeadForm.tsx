'use client';
import { CheckCircle, WarningCircle } from '@phosphor-icons/react';
import { useState, type FormEvent } from 'react';

type Status = 'idle' | 'sending' | 'done' | 'error';
type Errors = Partial<Record<'name' | 'email' | 'company', string>>;

const ENDPOINT = process.env.NEXT_PUBLIC_LEAD_ENDPOINT; // optional: any URL that accepts a JSON POST
const CONTACT = process.env.NEXT_PUBLIC_CONTACT_EMAIL; // fallback: opens the visitor's mail client
const SIZES = ['1 to 25', '26 to 100', '101 to 500', '501 to 2,000', 'More than 2,000'];

const field = 'h-11 w-full rounded-lg border border-border bg-card px-3 text-[14px] outline-none transition placeholder:text-muted-foreground/70 focus:border-primary focus:ring-4 focus:ring-primary/15 aria-[invalid=true]:border-bad-fg';

export function LeadForm() {
  const [status, setStatus] = useState<Status>('idle');
  const [errors, setErrors] = useState<Errors>({});

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const errs: Errors = {};
    if (!d.name?.trim()) errs.name = 'Enter your name.';
    if (!/^\S+@\S+\.\S+$/.test(d.email ?? '')) errs.email = 'Enter a valid work email.';
    if (!d.company?.trim()) errs.company = 'Enter your company name.';
    setErrors(errs);
    if (Object.keys(errs).length) return;

    if (!ENDPOINT && CONTACT) {
      const body = `Name: ${d.name}\nCompany: ${d.company}\nEmployees: ${d.size}\n\n${d.note ?? ''}`;
      window.location.href = `mailto:${CONTACT}?subject=${encodeURIComponent('Demo request: ' + d.company)}&body=${encodeURIComponent(body)}`;
      setStatus('done');
      return;
    }
    if (!ENDPOINT) { setStatus('error'); return; }
    setStatus('sending');
    try {
      const r = await fetch(ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(d) });
      setStatus(r.ok ? 'done' : 'error');
    } catch { setStatus('error'); }
  }

  if (status === 'done')
    return (
      <div role="status" className="rounded-2xl border border-border bg-card p-8 text-center">
        <CheckCircle size={40} weight="fill" className="mx-auto text-primary" />
        <h3 className="mt-4 text-lg font-semibold tracking-tight">Request received</h3>
        <p className="mx-auto mt-2 max-w-[34ch] text-[14px] leading-relaxed text-muted-foreground">We will reply within one business day to set a time for your walkthrough.</p>
      </div>
    );

  const Err = ({ k }: { k: keyof Errors }) => (errors[k] ? <p id={`${k}-err`} className="mt-1.5 text-[12px] text-bad-fg">{errors[k]}</p> : null);
  return (
    <form onSubmit={onSubmit} noValidate className="rounded-2xl border border-border bg-card p-6 shadow-[0_30px_60px_-34px_rgb(var(--shadow)/0.25)] sm:p-8">
      <div className="grid gap-5">
        <div><label htmlFor="name" className="mb-2 block text-[13px] font-medium">Your name</label><input id="name" name="name" autoComplete="name" className={field} aria-invalid={!!errors.name} aria-describedby="name-err" /><Err k="name" /></div>
        <div><label htmlFor="email" className="mb-2 block text-[13px] font-medium">Work email</label><input id="email" name="email" type="email" autoComplete="email" placeholder="name@company.co.ke" className={field} aria-invalid={!!errors.email} aria-describedby="email-err" /><Err k="email" /></div>
        <div className="grid gap-5 sm:grid-cols-2">
          <div><label htmlFor="company" className="mb-2 block text-[13px] font-medium">Company</label><input id="company" name="company" autoComplete="organization" className={field} aria-invalid={!!errors.company} aria-describedby="company-err" /><Err k="company" /></div>
          <div><label htmlFor="size" className="mb-2 block text-[13px] font-medium">Employees</label><select id="size" name="size" className={field} defaultValue={SIZES[1]}>{SIZES.map((s) => <option key={s}>{s}</option>)}</select></div>
        </div>
        <div><label htmlFor="note" className="mb-2 block text-[13px] font-medium">What are you using for payroll today? <span className="font-normal text-muted-foreground">(optional)</span></label><textarea id="note" name="note" rows={3} className={`${field} h-auto py-2.5`} /></div>
      </div>
      {status === 'error' && (
        <p role="alert" className="mt-5 flex items-start gap-2 rounded-lg border border-bad-fg/30 bg-bad-bg px-3 py-2.5 text-[13px] text-bad-fg"><WarningCircle size={16} className="mt-0.5 shrink-0" />{ENDPOINT || CONTACT ? 'Something went wrong sending that. Please try again.' : 'This form is not connected yet. Set NEXT_PUBLIC_LEAD_ENDPOINT or NEXT_PUBLIC_CONTACT_EMAIL.'}</p>
      )}
      <button disabled={status === 'sending'} className="mt-6 h-11 w-full rounded-lg bg-primary text-[14px] font-medium text-primary-foreground transition hover:opacity-90 active:-translate-y-px active:scale-[0.99] disabled:opacity-60">{status === 'sending' ? 'Sending…' : 'Book my walkthrough'}</button>
      <p className="mt-3 text-center text-[12px] text-muted-foreground">30-minute walkthrough on a demo company. No card, no commitment.</p>
    </form>
  );
}
