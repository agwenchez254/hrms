import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, kes, uuid } from '../api';
import { useAuth } from '../auth';
import { Badge, Card, Empty, Loading, Page, useAction, useLoad } from '../ui';
import { BatchPanel } from './BatchPanel';

/** Failure-reconciliation & retry workbench. Only FAILED lines are editable; paid lines can never be selected. */
export function Reconciliation() {
  const { id } = useParams();
  const { can } = useAuth();
  const runs = useLoad(() => api.get('/payroll/runs'));
  if (!id) {
    const open = (runs.data ?? []).filter((r: any) => ['PARTIALLY_SETTLED', 'SENT_TO_BANK_AWAITING_DISBURSEMENT', 'SETTLED'].includes(r.status));
    return (
      <Page title="Reconciliation & retry" sub="Fix failed bank lines and send corrected child batches — already-paid staff are never re-paid">
        <Loading error={runs.error} loading={runs.loading} />
        <Card><table><thead><tr><th>Period</th><th>Status</th><th /></tr></thead><tbody>
          {open.map((r: any) => <tr key={r.id}><td>{r.period}</td><td><Badge>{r.status}</Badge></td><td><Link to={`/reconciliation/${r.id}`}>Open workbench →</Link></td></tr>)}
          {!open.length && !runs.loading && <tr><td colSpan={3} className="muted">No runs awaiting reconciliation.</td></tr>}</tbody></table></Card>
      </Page>);
  }
  return <Workbench runId={Number(id)} canRetry={can('payroll:retry-create')} />;
}

function Workbench({ runId, canRetry }: { runId: number; canRetry: boolean }) {
  const detail = useLoad(() => api.get(`/payroll/runs/${runId}`), [runId]);
  const fails = useLoad(() => api.get(`/payroll/runs/${runId}/failures`), [runId]);
  const { run, banner } = useAction();
  const [edits, setEdits] = useState<Record<number, any>>({});
  const [sel, setSel] = useState<Record<number, boolean>>({});
  const [reason, setReason] = useState('');
  const [key, setKey] = useState(uuid()); // reused on double-click => server replays instead of creating a second batch
  const reloadAll = () => { detail.reload(); fails.reload(); };
  useEffect(() => { setSel({}); setEdits({}); }, [fails.data]);
  if (!detail.data || !fails.data) return <Page title="Reconciliation"><Loading error={detail.error ?? fails.error} loading /></Page>;
  const { run: r, lines, batches } = detail.data;
  const retryable = fails.data.lines.filter((l: any) => l.pay_status === 'FAILED');
  const paid = lines.filter((l: any) => l.pay_status === 'PAID').length;
  const e = (l: any, f: string) => edits[l.payroll_line_id]?.[f] ?? (f === 'amountCents' ? l.amount_cents / 100 : { bankName: l.bank_name, bankBranch: l.bank_branch, accountNo: l.account_no, phone: l.phone }[f]) ?? '';
  const set = (l: any, f: string, v: string) => setEdits({ ...edits, [l.payroll_line_id]: { ...edits[l.payroll_line_id], [f]: v } });
  const chosen = retryable.filter((l: any) => sel[l.payroll_line_id]);

  const create = () => run(() => api.post(`/payroll/runs/${runId}/retry-batches`, { reason, idempotencyKey: key, fixes: chosen.map((l: any) => ({
    payrollLineId: l.payroll_line_id, bankName: e(l, 'bankName'), bankBranch: e(l, 'bankBranch'), accountNo: e(l, 'accountNo'), phone: e(l, 'phone'),
    amountCents: Math.round(Number(e(l, 'amountCents')) * 100) })) }), 'Retry batch created (RETRY_DRAFT) — needs FINANCE_APPROVER signature').then((x) => { if (x) { setKey(uuid()); setReason(''); reloadAll(); } });

  return (
    <Page title={`Reconciliation — ${r.period}`} sub="Bank rejections → corrected child retry batch → approval → dispatch → settlement" actions={<><Badge>{r.status}</Badge><Link to={`/runs/${runId}`}>Run console →</Link></>}>
      {banner}
      <div className="mb-5 grid grid-cols-1 divide-y divide-border rounded-xl border border-border bg-card sm:grid-cols-[1.4fr_1fr_1fr] sm:divide-x sm:divide-y-0">
        {([['Paid', paid, 'text-primary'], ['Failed, retryable', retryable.length, 'text-destructive'], ['In a retry batch', fails.data.lines.length - retryable.length, 'text-foreground']] as [string, number, string][]).map(([k, v, c]) => (
          <div key={k} className="px-5 py-4"><div className="muted small">{k}</div><div className={`stat mb-0 ${c}`}>{v}</div></div>))}
      </div>
      <Card title="Failed lines">
        {!fails.data.lines.length ? <Empty title="No failed lines" hint="Bank rejections will appear here once a settlement report is logged." /> : <table>
          <thead><tr><th /><th>Staff</th><th>Bank reason</th><th>Bank</th><th>Branch</th><th>Account</th><th>Phone</th><th className="num">Amount (≤ net {''})</th><th>State</th></tr></thead>
          <tbody>{fails.data.lines.map((l: any) => { const ok = l.pay_status === 'FAILED'; return (
            <tr key={l.payroll_line_id} className={sel[l.payroll_line_id] ? 'sel' : ok ? '' : 'dim'}>
              <td><input type="checkbox" disabled={!ok || !canRetry} checked={!!sel[l.payroll_line_id]} onChange={(x) => setSel({ ...sel, [l.payroll_line_id]: x.target.checked })} /></td>
              <td>{l.staff_no}<br /><span className="muted small">{l.full_name}</span></td>
              <td><Badge tone="bad">{l.reason_code ?? '—'}</Badge><br /><span className="small muted">{l.reason_text}</span></td>
              {['bankName', 'bankBranch', 'accountNo', 'phone'].map((f) => <td key={f}><input disabled={!ok} style={{ width: 120 }} value={e(l, f)} onChange={(x) => set(l, f, x.target.value)} /></td>)}
              <td className="num"><input disabled={!ok} type="number" step="0.01" style={{ width: 110 }} value={e(l, 'amountCents')} onChange={(x) => set(l, 'amountCents', x.target.value)} /><div className="small muted">net {kes(l.net_cents)}</div></td>
              <td><Badge>{l.pay_status}</Badge></td></tr>); })}</tbody></table>}
        {canRetry && retryable.length > 0 && (
          <div className="row" style={{ marginTop: 12 }}>
            <input className="grow" placeholder="Audit reason (required) e.g. 'Corrected account confirmed with employee by phone'" value={reason} onChange={(x) => setReason(x.target.value)} />
            <button className="primary" disabled={!chosen.length || reason.trim().length < 5} onClick={create}>Create retry batch ({chosen.length})</button>
          </div>)}
        {!canRetry && <p className="muted small">Your role can view failures but cannot create retry batches.</p>}
      </Card>
      <h3 style={{ margin: '8px 0' }}>Batches</h3>
      {batches.map((b: any) => <BatchPanel key={b.id} batchId={b.id} onChange={reloadAll} />)}
    </Page>
  );
}
