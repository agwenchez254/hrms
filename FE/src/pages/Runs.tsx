import { Fragment, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, kes } from '../api';
import { useAuth } from '../auth';
import { Badge, Card, Empty, Loading, Page, useAction, useLoad } from '../ui';
import { BatchPanel } from './BatchPanel';

const FLOW = ['DRAFT', 'LOCKED', 'PENDING_APPROVAL', 'SIGNED_APPROVED', 'SENT_TO_BANK_AWAITING_DISBURSEMENT', 'SETTLED', 'RELEASED'];

export function Runs() {
  const { can } = useAuth();
  const { data, error, loading, reload } = useLoad(() => api.get('/payroll/runs'));
  const { run, banner } = useAction();
  const [period, setPeriod] = useState(new Date().toISOString().slice(0, 7));
  return (
    <Page title="Payroll runs" sub="Draft → lock → bank file → maker-checker approval → disbursement → settlement → payslip release">
      {banner}
      {can('payroll:prepare') && <Card title="New pay period"><div className="row"><input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} />
        <button className="primary" onClick={() => run(() => api.post('/payroll/runs', { period }), 'Run created').then(reload)}>Create draft run</button></div></Card>}
      <Card><Loading error={error} loading={loading} />
        <table><thead><tr><th>Period</th><th>Status</th><th className="num">Employees</th><th className="num">Total net (KES)</th><th>Snapshot</th><th /></tr></thead>
          <tbody>{data?.map((r: any) => <tr key={r.id}><td><strong>{r.period}</strong></td><td><Badge>{r.status}</Badge></td><td className="num">{r.line_count}</td><td className="num">{kes(r.total_net_cents)}</td>
            <td className="small muted">{r.snapshot_hash ? r.snapshot_hash.slice(0, 10) + '…' : '—'}</td><td><Link to={`/runs/${r.id}`}>Open console →</Link></td></tr>)}</tbody></table>
        {!loading && !data?.length && <Empty title="No payroll runs yet" hint="Create a draft for a pay period to begin: compute, lock, generate the bank file, then send for approval." />}
      </Card>
    </Page>
  );
}

export function RunConsole() {
  const { id } = useParams();
  const { can } = useAuth();
  const { data, error, loading, reload } = useLoad(() => api.get(`/payroll/runs/${id}`), [id]);
  const { run, banner } = useAction();
  const [fmt, setFmt] = useState('CSV');
  const [open, setOpen] = useState<number | null>(null);
  const [adj, setAdj] = useState({ employeeId: 0, kind: 'UNPAID_DAYS', name: 'Unpaid leave', amount: 0, days: 1 });
  if (!data) return <Page title="Payroll run"><Loading error={error} loading={loading} /></Page>;
  const { run: r, lines, batches } = data;
  const original = batches.find((b: any) => b.kind === 'ORIGINAL');
  const retries = batches.filter((b: any) => b.kind === 'RETRY');
  const idx = FLOW.indexOf(r.status === 'PARTIALLY_SETTLED' ? 'SENT_TO_BANK_AWAITING_DISBURSEMENT' : r.status);
  const act = (p: string, ok: string, body?: unknown) => run(() => api.post(`/payroll/runs/${r.id}/${p}`, body), ok).then(reload);
  const totals = lines.reduce((t: any, l: any) => ({ gross: t.gross + l.gross_cents, paye: t.paye + l.paye_cents, net: t.net + l.net_cents }), { gross: 0, paye: 0, net: 0 });

  return (
    <Page title={`Payroll ${r.period}`} sub={`Run #${r.id}`} actions={<Badge>{r.status}</Badge>}>
      {banner}
      <div className="steps">{FLOW.map((s, i) => <span key={s} className={`step ${i < idx ? 'done' : i === idx ? 'cur' : ''}`}>{s.replace(/_/g, ' ').replace('AWAITING DISBURSEMENT', '')}</span>)}</div>

      <Card title="Actions">
        <div className="row">
          {r.status === 'DRAFT' && can('payroll:prepare') && <>
            <button onClick={() => act('compute', 'Recomputed')}>Compute / recompute</button>
            <button className="primary" disabled={!lines.length} onClick={() => confirm('Lock the run? Lines become immutable.') && act('lock', 'Run locked')}>Lock run</button></>}
          {r.status === 'LOCKED' && can('payroll:prepare') && !original && <>
            <select value={fmt} onChange={(e) => setFmt(e.target.value)}><option>CSV</option><option>FIXED</option><option>XML</option></select>
            <button className="primary" onClick={() => act('bank-file', 'Bank file generated', { format: fmt })}>Generate bank file</button></>}
          {r.status === 'PARTIALLY_SETTLED' && <Link to={`/reconciliation/${r.id}`}><button className="primary">Open reconciliation workbench →</button></Link>}
          {r.status === 'SETTLED' && can('payroll:release') && <button className="primary" onClick={() => act('release', 'Payslips released')}>Release payslips</button>}
          {r.status === 'SETTLED' && !can('payroll:release') && <span className="muted">Waiting for HR to release payslips.</span>}
          {can('payroll:read') && <><button onClick={() => api.download(`/reports/paye/${r.id}/csv`, `PAYE-${r.period}.csv`)}>PAYE schedule CSV</button></>}
        </div>
        {r.status === 'DRAFT' && can('payroll:prepare') && (
          <div className="row" style={{ marginTop: 12 }}>
            <select value={adj.employeeId} onChange={(e) => setAdj({ ...adj, employeeId: +e.target.value })}><option value={0}>Employee…</option>{lines.map((l: any) => <option key={l.id} value={l.employee_id}>{l.staff_no} {l.full_name}</option>)}</select>
            <select value={adj.kind} onChange={(e) => setAdj({ ...adj, kind: e.target.value })}><option value="UNPAID_DAYS">Unpaid days (attendance)</option><option value="EARNING">Earning</option><option value="DEDUCTION">Deduction</option></select>
            {adj.kind === 'UNPAID_DAYS' ? <input type="number" min={0} value={adj.days} onChange={(e) => setAdj({ ...adj, days: +e.target.value })} style={{ width: 80 }} />
              : <input type="number" min={0} value={adj.amount} onChange={(e) => setAdj({ ...adj, amount: +e.target.value })} style={{ width: 110 }} placeholder="KES" />}
            <input value={adj.name} onChange={(e) => setAdj({ ...adj, name: e.target.value })} />
            <button disabled={!adj.employeeId} onClick={() => run(() => api.post(`/payroll/runs/${r.id}/adjustments`, { items: [{ employeeId: adj.employeeId, kind: adj.kind, name: adj.name, days: adj.days, amountCents: Math.round(adj.amount * 100) }] }), 'Adjustment added — recompute to apply')}>Add adjustment</button>
          </div>)}
      </Card>

      {original && <BatchPanel batchId={original.id} onChange={reload} />}
      {retries.map((b: any) => <BatchPanel key={b.id} batchId={b.id} onChange={reload} />)}

      <Card title="Payroll lines" actions={<span className="muted small">Gross {kes(totals.gross)} · PAYE {kes(totals.paye)} · Net {kes(totals.net)}</span>}>
        <table><thead><tr><th>Staff</th><th>Name</th><th>Profile</th><th className="num">Gross</th><th className="num">NSSF</th><th className="num">SHIF</th><th className="num">AHL</th><th className="num">PAYE</th><th className="num">Net</th><th>Pay</th><th /></tr></thead>
          <tbody>{lines.map((l: any) => <Fragment key={l.id}>
            <tr className={l.hold_reason ? 'dim' : ''} onClick={() => setOpen(open === l.id ? null : l.id)} style={{ cursor: 'pointer' }}>
              <td>{l.staff_no}</td><td>{l.full_name}</td><td className="small">{l.pay_profile === 'WITH_ALLOWANCES' ? 'With allow.' : 'Basic only'}</td>
              <td className="num">{kes(l.gross_cents)}</td><td className="num">{kes(l.nssf_ee_cents)}</td><td className="num">{kes(l.shif_cents)}</td><td className="num">{kes(l.ahl_ee_cents)}</td>
              <td className="num">{kes(l.paye_cents)}</td><td className="num"><strong>{kes(l.net_cents)}</strong></td>
              <td>{l.hold_reason ? <Badge tone="bad">{`HOLD: ${l.hold_reason}`}</Badge> : <Badge>{l.pay_status}</Badge>}{l.release_override ? <Badge tone="info">override</Badge> : null}</td>
              <td>{can('payroll:release-override') && !['DRAFT', 'LOCKED', 'PENDING_APPROVAL'].includes(r.status) && r.status !== 'RELEASED' && !l.release_override &&
                <button onClick={(e) => { e.stopPropagation(); const reason = prompt(`Reason for releasing ${l.full_name}'s payslip early?`); if (reason) act('release-override', 'Override recorded', { employeeId: l.employee_id, reason }); }}>Release…</button>}</td>
            </tr>
            {open === l.id && <tr><td colSpan={11}><div className="small" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: 6 }}>
              {([['Basic', l.breakdown.basic], ['Taxable allowances', l.breakdown.cashAllowances], ['Non-taxable cash', l.breakdown.nonTaxableCash], ['Benefits in kind', l.breakdown.benefitsInKind], ['Reimbursements', l.breakdown.reimbursements],
                ['Pensionable', l.breakdown.pensionable], ['Taxable pay', l.breakdown.taxable], ['Tax charged', l.breakdown.taxCharged], ['Personal relief', l.breakdown.personalRelief], ['Insurance relief', l.breakdown.insuranceRelief],
                ['Employer NSSF', l.breakdown.nssfEr], ['Employer AHL', l.breakdown.ahlEr], ['NITA', l.breakdown.nita]] as [string, number][]).map(([k, v]) => <div key={k}><span className="muted">{k}</span><br />{kes(v)}</div>)}</div></td></tr>}
          </Fragment>)}</tbody></table>
      </Card>
    </Page>
  );
}
