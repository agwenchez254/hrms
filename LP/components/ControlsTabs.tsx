'use client';
import { ArrowsClockwise, Fingerprint, ShieldCheck } from '@phosphor-icons/react';
import { useState } from 'react';

type Tone = 'ok' | 'bad' | 'dim' | 'txt';
const TABS: { id: string; icon: typeof ShieldCheck; title: string; body: string; file: string; lines: [Tone, string][] }[] = [
  { id: 'mc', icon: ShieldCheck, title: 'Maker-checker, enforced', file: 'approvals.log',
    body: 'The person who prepares a run can never sign it. A checker and an approver sign in order, and the system checks this on every request, not just in the interface.',
    lines: [['dim', '# batch PAY-2026-12 / original'], ['txt', 'created_by   PAYROLL_PREPARER'], ['ok', 'sign  CHECKER    ok        step 1 of 2'], ['ok', 'sign  APPROVER   ok        step 2 of 2'], ['bad', 'sign  PREPARER   403       SELF_APPROVAL_BLOCKED'], ['dim', '# state -> SIGNED_APPROVED']] },
  { id: 'hash', icon: Fingerprint, title: 'Bank files sealed by hash', file: 'bank-file.sha256',
    body: 'Each bank file is hashed when it is generated and again when it is sent. If a single byte changes in between, the batch refuses to go.',
    lines: [['dim', '# bank_batches / BATCH-0047'], ['txt', 'generated  sha256 9f2c71ab04e8d6c3'], ['ok', 'dispatch   sha256 9f2c71ab04e8d6c3  match'], ['dim', '# after a manual edit of one account number'], ['bad', 'dispatch   sha256 41be07d35a90c1f2  MISMATCH'], ['bad', 'batch refused: file changed since signing']] },
  { id: 'retry', icon: ArrowsClockwise, title: 'Retries that cannot double-pay', file: 'retry-batch.log',
    body: 'When a bank rejects some lines, only those lines move to a retry batch. A database rule stops any line that is already paid from being paid again.',
    lines: [['dim', '# settlement report, 3 lines'], ['ok', 'L12  PAID'], ['bad', 'L13  FAILED   invalid account'], ['txt', 'retry R1   lines: L13   key: L13:2'], ['bad', 'retry R1   + L12  rejected, already PAID'], ['dim', '# unique index uq_live_batch_line']] },
];
const tone: Record<Tone, string> = { ok: 'text-good-fg', bad: 'text-bad-fg', dim: 'text-muted-foreground', txt: 'text-foreground' };

/** Feature list on the left, matching "record" panel on the right. Isolated client leaf; panel re-keys so it fades in per tab. */
export function ControlsTabs() {
  const [i, setI] = useState(0);
  const tab = TABS[i];
  return (
    <div className="mt-14 grid items-start gap-8 lg:grid-cols-[1fr_1.1fr] lg:gap-14">
      <div role="tablist" aria-label="Controls" className="divide-y divide-border border-y border-border">
        {TABS.map((t, n) => {
          const on = n === i;
          return (
            <button key={t.id} role="tab" id={`tab-${t.id}`} aria-selected={on} aria-controls="controls-panel" onClick={() => setI(n)}
              className={`block h-auto w-full py-6 text-left transition ${on ? '' : 'opacity-60 hover:opacity-100'}`}>
              <span className="flex items-center gap-3"><span className={`grid size-9 place-items-center rounded-lg border transition ${on ? 'border-primary/40 bg-tint text-primary' : 'border-border bg-card text-muted-foreground'}`}><t.icon size={18} /></span><span className="text-[17px] font-semibold tracking-tight">{t.title}</span></span>
              <span className={`grid transition-all duration-300 ${on ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}><span className="overflow-hidden"><span className="mt-3 block max-w-[52ch] pl-12 leading-relaxed text-muted-foreground">{t.body}</span></span></span>
            </button>
          );
        })}
      </div>
      <div role="tabpanel" id="controls-panel" aria-labelledby={`tab-${tab.id}`} className="overflow-hidden rounded-2xl border border-border bg-card shadow-[0_30px_60px_-34px_rgb(var(--shadow)/0.25)]">
        <div className="flex items-center gap-2 border-b border-border px-4 py-3"><span className="size-2.5 rounded-full bg-border" /><span className="size-2.5 rounded-full bg-border" /><span className="size-2.5 rounded-full bg-border" /><span className="ml-3 font-mono text-[11px] text-muted-foreground">{tab.file}</span></div>
        <pre key={tab.id} className="panel-in overflow-x-auto p-5 font-mono text-[12.5px] leading-[1.9]">{tab.lines.map(([t, l], n) => <span key={n} className={`block whitespace-pre ${tone[t]}`}>{l}</span>)}</pre>
      </div>
    </div>
  );
}
