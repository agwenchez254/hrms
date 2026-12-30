import { useState } from 'react';
import { api, kes } from '../api';
import { useAuth } from '../auth';
import { Badge, Card, Hash, Loading, useAction, useLoad } from '../ui';

export const REASONS = ['INVALID_ACCOUNT', 'ACCOUNT_CLOSED', 'ACCOUNT_NAME_MISMATCH', 'INVALID_BRANCH', 'INVALID_PHONE', 'INSUFFICIENT_FUNDS', 'LIMIT_EXCEEDED', 'BANK_TECHNICAL_ERROR', 'OTHER'];

/** One bank batch (original or retry): hash, signatures, and the state-appropriate approval / dispatch / settlement actions. */
export function BatchPanel({ batchId, onChange }: { batchId: number; onChange: () => void }) {
  const { can } = useAuth();
  const { data: b, error, loading, reload } = useLoad(() => api.get(`/payroll/batches/${batchId}`), [batchId]);
  const { run, banner } = useAction();
  const [results, setResults] = useState<Record<number, { status: string; reasonCode: string }>>({});
  const [ref, setRef] = useState('BANK-REPORT-' + new Date().toISOString().slice(0, 10));
  if (!b) return <Loading error={error} loading={loading} />;
  const done = () => { reload(); onChange(); };
  const act = (path: string, ok: string, body: unknown = { expectedVersion: b.version }) => run(() => api.post(`/payroll/batches/${b.id}/${path}`, body), ok).then((r) => r && done());
  const pending = b.lines.filter((l: any) => l.status === 'PENDING');
  const sent = ['SENT_TO_BANK_AWAITING_DISBURSEMENT', 'RETRY_SENT'].includes(b.status);
  const res = (id: number) => results[id] ?? { status: 'SUCCESS', reasonCode: 'INVALID_ACCOUNT' };
  const settle = () => run(() => api.post(`/payroll/batches/${b.id}/settlement`, { reference: ref, lines: pending.map((l: any) => ({ batchLineId: l.id, status: res(l.id).status,
    ...(res(l.id).status === 'FAILED' ? { reasonCode: res(l.id).reasonCode, reasonText: 'Rejected by bank' } : { bankRef: 'TXN' + l.id }) })) }), 'Settlement logged').then((r) => r && done());

  return (
    <Card title={<>{b.reference} <Badge>{b.status}</Badge> <span className="muted small">{b.kind} · v{b.version} · {b.line_count} lines · KES {kes(b.total_cents)}</span></>}
      actions={<>
        <button onClick={() => api.download(`/payroll/batches/${b.id}/file`, `${b.reference}.${b.file_format === 'XML' ? 'xml' : b.file_format === 'CSV' ? 'csv' : 'txt'}`)}>Download file</button>
        {b.status === 'GENERATED' && can('payroll:prepare') && <button className="primary" onClick={() => act('submit', 'Submitted for finance review')}>Submit for approval</button>}
        {['PENDING_APPROVAL', 'RETRY_DRAFT'].includes(b.status) && can('payroll:sign-checker', 'payroll:sign-approver') && <button className="primary" onClick={() => act('sign', 'Signed')}>Sign (maker-checker)</button>}
        {['SIGNED_APPROVED', 'RETRY_SIGNED'].includes(b.status) && can('payroll:dispatch') && <button className="primary" onClick={() => act('dispatch', 'Marked as sent to bank')}>Mark dispatched to bank</button>}
        {['RETRY_DRAFT', 'RETRY_SIGNED'].includes(b.status) && can('payroll:retry-create') && <button className="danger" onClick={() => { const reason = prompt('Reason for cancelling this retry batch?'); if (reason) act('cancel', 'Retry batch cancelled', { reason }); }}>Cancel</button>}
      </>}>
      {banner}
      <p className="small">SHA-256 <Hash h={b.file_hash} /> {b.retry_reason && <span className="muted"> · retry reason: {b.retry_reason}</span>}</p>
      <div className="row small" style={{ marginBottom: 8 }}>
        <strong>Signatures:</strong>{b.signatures.length === 0 && <span className="muted">none yet</span>}
        {b.signatures.map((s: any) => <span key={s.step}><Badge tone={s.valid ? 'good' : 'bad'}>{s.step} {s.valid ? 'valid' : 'INVALID'}</Badge> <span className="muted">user #{s.signerId}</span></span>)}
      </div>
      <table>
        <thead><tr><th>Staff</th><th>Name</th><th>Bank / account</th><th className="num">Amount</th><th>Status</th><th>Bank reason</th>{sent && <th>Report</th>}</tr></thead>
        <tbody>{b.lines.map((l: any) => (
          <tr key={l.id}><td>{l.staff_no}</td><td>{l.full_name}</td><td>{l.bank_name} · {l.account_no || l.phone}</td><td className="num">{kes(l.amount_cents)}</td>
            <td><Badge>{l.status}</Badge></td><td className="small">{l.reason_code ? `${l.reason_code}${l.reason_text ? ' – ' + l.reason_text : ''}` : ''}</td>
            {sent && <td>{l.status === 'PENDING' && can('payroll:settlement-log') && <div className="row">
              <select value={res(l.id).status} onChange={(e) => setResults({ ...results, [l.id]: { ...res(l.id), status: e.target.value } })}><option>SUCCESS</option><option>FAILED</option></select>
              {res(l.id).status === 'FAILED' && <select value={res(l.id).reasonCode} onChange={(e) => setResults({ ...results, [l.id]: { ...res(l.id), reasonCode: e.target.value } })}>{REASONS.map((r) => <option key={r}>{r}</option>)}</select>}</div>}</td>}
          </tr>))}</tbody>
      </table>
      {sent && pending.length > 0 && can('payroll:settlement-log') && (
        <div className="row" style={{ marginTop: 12 }}>
          <label style={{ margin: 0 }}>Bank report reference<input value={ref} onChange={(e) => setRef(e.target.value)} /></label>
          <button className="primary" onClick={settle}>Log settlement ({pending.length} pending)</button>
          <button onClick={() => setResults({})}>Reset to all success</button>
        </div>)}
      {b.settlements.length > 0 && <p className="small muted">Reports logged: {b.settlements.map((s: any) => s.reference).join(', ')}</p>}
    </Card>
  );
}
