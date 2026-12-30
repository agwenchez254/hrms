import { WarningCircle, CheckCircle, Tray } from '@phosphor-icons/react';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ApiError } from './api';
import { BadgeBase } from '@/components/ui/badge';
import { CardRoot } from '@/components/ui/card';
import { ProgressBar } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';

export function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const reload = useCallback(() => { setLoading(true); fn().then((d) => { setData(d); setError(null); }).catch((e) => setError(e.message)).finally(() => setLoading(false)); }, deps); // eslint-disable-line
  useEffect(reload, [reload]);
  return { data, error, loading, reload, setData };
}

/** Runs an async action and surfaces API errors (with their code) in an inline banner. */
export function useAction() {
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const run = async <T,>(fn: () => Promise<T>, okText?: string): Promise<T | undefined> => {
    try { const r = await fn(); setMsg(okText ? { kind: 'ok', text: okText } : null); return r; }
    catch (e) { setMsg({ kind: 'err', text: e instanceof ApiError ? `${e.message} (${e.code})` : String(e) }); }
  };
  const banner = msg ? (
    <div className={`banner ${msg.kind}`} role="status" onClick={() => setMsg(null)}>
      {msg.kind === 'ok' ? <CheckCircle size={16} weight="fill" className="mt-0.5 shrink-0" /> : <WarningCircle size={16} weight="fill" className="mt-0.5 shrink-0" />}{msg.text}
    </div>) : null;
  return { run, banner };
}

export const Badge = ({ children, tone }: { children: ReactNode; tone?: 'good' | 'bad' | 'warn' | 'info' }) => {
  const s = String(children);
  const t = tone ?? (/(SETTLED|PAID|SIGNED|RELEASED|COMPLETED|ACCEPTED|ACTIVE|AVAILABLE|VALID)/.test(s) && !/PARTIAL/.test(s) ? 'good'
    : /(FAIL|REJECT|CANCEL|HOLD|INVALID|DECLINED|LOST)/.test(s) ? 'bad' : /(PENDING|RETRY|PARTIAL|DRAFT|IN_|REPAIR|OFFBOARD)/.test(s) ? 'warn' : 'info');
  return <BadgeBase tone={t}>{s.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase())}</BadgeBase>;
};

export const Card = ({ title, actions, children }: { title?: ReactNode; actions?: ReactNode; children: ReactNode }) => (
  <CardRoot className="mb-5 p-5">
    {(title || actions) && <header className="mb-4 flex flex-wrap items-center justify-between gap-3"><h3 className="flex flex-wrap items-center gap-2">{title}</h3><div className="row">{actions}</div></header>}
    {children}
  </CardRoot>
);

export const Page = ({ title, sub, children, actions }: { title: string; sub?: string; children: ReactNode; actions?: ReactNode }) => (
  <div className="page-in mx-auto w-full max-w-[1240px]">
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
      <div><h1>{title}</h1>{sub && <p className="muted mt-1 max-w-[70ch]">{sub}</p>}</div>
      <div className="row">{actions}</div>
    </div>
    {children}
  </div>
);

/** Skeleton while loading, inline error otherwise. */
export const Loading = ({ error, loading }: { error: string | null; loading: boolean }) =>
  error ? <div className="banner err"><WarningCircle size={16} weight="fill" className="mt-0.5" />{error}</div>
    : loading ? <div className="space-y-2.5 py-1"><Skeleton className="h-4 w-1/3" /><Skeleton className="h-9 w-full" /><Skeleton className="h-9 w-full" /><Skeleton className="h-9 w-4/5" /></div> : null;

export const Empty = ({ title, hint }: { title: string; hint?: string }) => (
  <div className="flex flex-col items-center gap-1.5 py-10 text-center"><Tray size={26} className="text-muted-foreground/50" /><p className="font-medium text-foreground">{title}</p>{hint && <p className="muted small max-w-[44ch]">{hint}</p>}</div>
);

export const Progress = ({ pct }: { pct: number }) => <ProgressBar value={pct} />;
export const Hash = ({ h }: { h?: string | null }) => <code className="hash" title={h ?? ''}>{h ? h.slice(0, 10) + '…' + h.slice(-6) : '—'}</code>;
