'use client';
import { ArrowLeft, ArrowRight, Pause, Play } from '@phosphor-icons/react/dist/ssr';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Mark } from './Logos';
import { Reveal } from './Reveal';

// DUMMY DATA: people, companies and quotes are invented placeholders. Replace with real, permissioned testimonials.
// `tone` picks one of the three palette colours (emerald, amber, sky) for the slide accents.
const SLIDES = [
  { quote: 'We used to resend the whole bank file when four lines bounced. Now we retry those four, and the paid lines are locked out. Finance stopped dreading the 25th.', name: 'Wanjiru Mwangi', role: 'Head of Finance', company: 'Tana Logistics', mark: 0, tone: 'emerald', result: 'Retry batches, not resends' },
  { quote: 'The checker and approver steps meant our auditors stopped asking for screenshots. The record is simply there.', name: 'Kipchirchir Barasa', role: 'Internal Auditor', company: 'Mara Health Group', mark: 2, tone: 'sky', result: 'Audit evidence on demand' },
  { quote: 'An NSSF or SHIF change used to cost a weekend in spreadsheets. Now it is a dated version and a second approver.', name: 'Achieng Odhiambo', role: 'HR Operations Lead', company: 'Savannah Grain Co.', mark: 1, tone: 'amber', result: 'Rate changes in minutes' },
  { quote: 'New hires get their laptop and their contract ticked off by the line manager, and HR sees it without chasing anyone.', name: 'Otieno Karanja', role: 'People Partner', company: 'Nyota Telecom', mark: 4, tone: 'emerald', result: 'Onboarding without chasing' },
  { quote: 'When someone leaves, an unreturned phone shows up in clearance before it shows up as a surprise on the final payslip.', name: 'Mwikali Nzomo', role: 'Finance Manager', company: 'Rift Valley Dairies', mark: 5, tone: 'sky', result: 'Clearance tied to final pay' },
] as const;

const TONES = {
  emerald: { bar: 'bg-primary', chip: 'bg-tint text-primary', avatar: 'bg-primary text-primary-foreground', glow: 'from-primary/15' },
  sky: { bar: 'bg-sky', chip: 'bg-sky-bg text-sky-fg', avatar: 'bg-sky text-white dark:text-[#061826]', glow: 'from-sky/15' },
  amber: { bar: 'bg-sun', chip: 'bg-sun-bg text-sun-fg', avatar: 'bg-sun text-[#2b1a02]', glow: 'from-sun/20' },
} as const;

const INTERVAL = 6500;

const initials = (n: string) => n.split(' ').map((p) => p[0]).join('');

/** Autoplay carousel. Autoplay stops while hovered or focused, when the user pauses it, when the tab is hidden, and under reduced motion. */
export function Testimonials() {
  const [i, setI] = useState(0);
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const [reduced, setReduced] = useState(false);
  const [hidden, setHidden] = useState(false);
  const n = SLIDES.length;

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReduced(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    const vis = () => setHidden(document.visibilityState === 'hidden');
    document.addEventListener('visibilitychange', vis);
    return () => { mq.removeEventListener('change', sync); document.removeEventListener('visibilitychange', vis); };
  }, []);

  const playing = !hover && !focus && !userPaused && !reduced && !hidden;

  // Restarts the timer on every slide change, so manual navigation gets a full interval.
  useEffect(() => {
    if (!playing) return;
    const t = window.setTimeout(() => setI((v) => (v + 1) % n), INTERVAL);
    return () => window.clearTimeout(t);
  }, [playing, i, n]);

  const go = useCallback((d: number) => setI((v) => (v + d + n) % n), [n]);
  const root = useRef<HTMLDivElement>(null);

  return (
    <section id="customers" className="relative overflow-hidden border-y border-border bg-muted/40 py-24">
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        <Reveal><p className="font-mono text-[11px] uppercase tracking-[0.14em] text-primary">Customers</p><h2 className="mt-3 max-w-[22ch] text-3xl font-semibold tracking-tight md:text-4xl">Teams that stopped holding their breath on payday</h2></Reveal>

        <div
          ref={root}
          role="region" aria-roledescription="carousel" aria-label="Customer testimonials"
          className="mt-12"
          onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
          onFocus={(e) => { if (e.target.matches(':focus-visible')) setFocus(true); }}
          onBlur={(e) => { if (!root.current?.contains(e.relatedTarget as Node | null)) setFocus(false); }}
          onKeyDown={(e) => { if (e.key === 'ArrowRight') go(1); if (e.key === 'ArrowLeft') go(-1); }}
        >
          <div className="overflow-hidden rounded-2xl">
            <div className="flex transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none" style={{ transform: `translateX(-${i * 100}%)` }} aria-live={playing ? 'off' : 'polite'}>
              {SLIDES.map((s, idx) => {
                const t = TONES[s.tone];
                return (
                  <figure key={s.name} role="group" aria-roledescription="slide" aria-label={`${idx + 1} of ${n}`} aria-hidden={idx !== i} inert={idx !== i}
                    className="relative grid w-full shrink-0 gap-8 overflow-hidden border border-border bg-card p-8 sm:p-10 lg:grid-cols-[1.6fr_1fr] lg:gap-14 lg:p-12 rounded-2xl">
                    <span aria-hidden className={`absolute inset-y-0 left-0 w-1.5 ${t.bar}`} />
                    <span aria-hidden className={`pointer-events-none absolute -right-24 -top-24 size-72 rounded-full bg-gradient-to-br ${t.glow} to-transparent blur-2xl`} />
                    <div className="relative">
                      <span aria-hidden className="block font-mono text-6xl leading-none text-primary/30">&ldquo;</span>
                      <blockquote className="-mt-2 text-[21px] font-medium leading-[1.4] tracking-tight sm:text-[25px]">{s.quote}</blockquote>
                    </div>
                    <figcaption className="relative flex flex-col justify-end gap-6 lg:border-l lg:border-border lg:pl-10">
                      <span className={`w-fit rounded-full px-3 py-1 text-[12px] font-medium ${t.chip}`}>{s.result}</span>
                      <span className="flex items-center gap-3">
                        <span aria-hidden className={`grid size-11 shrink-0 place-items-center rounded-full font-mono text-[13px] font-semibold ${t.avatar}`}>{initials(s.name)}</span>
                        <span className="leading-tight"><span className="block font-medium">{s.name}</span><span className="flex items-center gap-1.5 text-[13px] text-muted-foreground"><Mark n={s.mark} className="size-3.5" />{s.role}, {s.company}</span></span>
                      </span>
                    </figcaption>
                  </figure>
                );
              })}
            </div>
          </div>

          <div className="mt-6 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2" role="group" aria-label="Choose testimonial">
              {SLIDES.map((s, idx) => (
                <button key={s.name} type="button" onClick={() => setI(idx)} aria-label={`Show testimonial ${idx + 1}: ${s.name}`} aria-current={idx === i}
                  className="group relative h-6 px-0.5">
                  <span className={`block h-1.5 overflow-hidden rounded-full transition-all duration-300 ${idx === i ? 'w-10 ' + TONES[s.tone].bar : 'w-4 bg-border group-hover:bg-muted-foreground/50'}`}>
                                      </span>
                </button>))}
            </div>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setUserPaused((p) => !p)} aria-pressed={userPaused} aria-label={userPaused ? 'Play testimonials' : 'Pause testimonials'}
                className="grid size-10 place-items-center rounded-lg border border-border bg-card transition hover:bg-muted active:scale-[0.96]">{userPaused ? <Play size={16} weight="fill" /> : <Pause size={16} weight="fill" />}</button>
              <button type="button" onClick={() => go(-1)} aria-label="Previous testimonial" className="grid size-10 place-items-center rounded-lg border border-border bg-card transition hover:bg-muted active:scale-[0.96]"><ArrowLeft size={16} weight="bold" /></button>
              <button type="button" onClick={() => go(1)} aria-label="Next testimonial" className="grid size-10 place-items-center rounded-lg border border-border bg-card transition hover:bg-muted active:scale-[0.96]"><ArrowRight size={16} weight="bold" /></button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
