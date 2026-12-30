import { ArrowsClockwise, SealCheck } from '@phosphor-icons/react/dist/ssr';

const STEPS = ['Draft', 'Locked', 'Approval', 'Signed', 'Sent', 'Settled', 'Released'];
const ROWS: [string, string, string, 'good' | 'bad'][] = [
  ['Alice Njeri', 'E003', '70,441.65', 'good'],
  ['Brian Kiptoo', 'E004', '47,903.10', 'bad'],
  ['Cynthia Achieng', 'E005', '36,812.45', 'good'],
];

/** Static product vignette (server component): a payroll run mid-approval with one rejected line. */
export function RunPreview() {
  return (
    <div className="relative">
      <div className="rounded-2xl border border-border bg-card p-5 shadow-[0_30px_60px_-30px_rgb(var(--shadow)/0.25)] sm:p-6">
        <div className="mb-4 flex items-center justify-between">
          <div><p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">Payroll run</p><p className="font-mono text-lg font-medium tracking-tight">2026-12</p></div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-warn-bg px-2.5 py-0.5 text-[11px] font-medium text-warn-fg"><span className="breathe size-1.5 rounded-full bg-amber-500" />Partially settled</span>
        </div>
        <div className="mb-5 grid grid-cols-7 gap-1" aria-label="Run progress: settled">
          {STEPS.map((s, i) => <div key={s}><div className={`h-1 rounded-full ${i < 6 ? 'bg-primary' : 'bg-border'}`} /><p className={`mt-1.5 hidden text-[10px] sm:block ${i < 6 ? 'text-foreground' : 'text-muted-foreground'}`}>{s}</p></div>)}
        </div>
        <ul className="divide-y divide-border border-y border-border">
          {ROWS.map(([name, no, net, st]) => (
            <li key={no} className="flex items-center gap-3 py-3">
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-foreground text-[11px] font-medium text-background">{name.split(' ').map((p) => p[0]).join('')}</span>
              <div className="min-w-0 flex-1"><p className="truncate text-[13px] font-medium">{name}</p><p className="font-mono text-[11px] text-muted-foreground">{no}</p></div>
              <span className="font-mono text-[13px] tabular-nums">{net}</span>
              <span className={`w-[92px] rounded-full px-2 py-0.5 text-center text-[11px] font-medium ${st === 'good' ? 'bg-good-bg text-good-fg' : 'bg-bad-bg text-bad-fg'}`}>{st === 'good' ? 'Paid' : 'Invalid account'}</span>
            </li>))}
        </ul>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5"><SealCheck size={14} weight="fill" className="text-primary" />Checker and approver signed</span>
          <span className="font-mono">sha256 9f2c71ab04e8…c86ab3</span>
        </div>
      </div>
      <div className="float absolute -bottom-5 -left-3 hidden items-center gap-2.5 rounded-xl border border-border bg-card px-3.5 py-2.5 shadow-[0_18px_40px_-18px_rgb(var(--shadow)/0.3)] sm:flex">
        <span className="grid size-7 place-items-center rounded-lg bg-tint text-primary"><ArrowsClockwise size={15} weight="bold" /></span>
        <div className="leading-tight"><p className="text-[12px] font-medium">Retry batch R1</p><p className="text-[11px] text-muted-foreground">1 line · paid lines locked out</p></div>
      </div>
    </div>
  );
}
