import { useState } from 'react';
import { api, kes } from '../api';
import { useAuth } from '../auth';
import { Badge, Card, Empty, Loading, Page, useAction, useLoad } from '../ui';

const P9_COLS: [string, string][] = [['period', 'Month'], ['basic', 'Basic'], ['benefitsNonCash', 'Benefits'], ['cashAllowances', 'Allowances'], ['gross', 'Gross'], ['definedContribution', 'NSSF'],
  ['shif', 'SHIF'], ['ahl', 'AHL'], ['ownerOccupiedInterest', 'Mortgage int.'], ['taxablePay', 'Taxable pay'], ['taxCharged', 'Tax charged'], ['personalRelief', 'Pers. relief'], ['insuranceRelief', 'Ins. relief'], ['paye', 'PAYE']];

export function Payslips() {
  const { me, can } = useAuth();
  const privileged = can('p9a:read-any');
  const emps = useLoad(() => (privileged ? api.get('/employees') : Promise.resolve([])));
  const [empId, setEmpId] = useState<number>(me?.employeeId ?? 0);
  const [year, setYear] = useState(new Date().getFullYear());
  const own = useLoad(() => api.get('/me/payslips'));
  const card = useLoad(() => (empId ? api.get(`/p9a/${empId}?year=${year}`) : Promise.resolve(null)), [empId, year]);
  const [slip, setSlip] = useState<any>(null);
  const { run, banner } = useAction();
  const b = slip?.breakdown;
  const Row = ({ k, v, neg }: { k: string; v: number; neg?: boolean }) => v ? <tr><td>{k}</td><td className="num">{neg ? '−' : ''}{kes(v)}</td></tr> : null;

  return (
    <Page title="Payslips & P9A" sub="Payslips appear only after finance settlement and HR release">
      {banner}
      <div className="split" style={{ gridTemplateColumns: '300px 1fr' }}>
        <Card title="My payslips"><Loading error={own.error} loading={own.loading} />
          {(own.data ?? []).map((p: any) => <div key={p.id} className={`list-item ${slip?.id === p.id ? 'sel' : ''}`} onClick={() => run(() => api.get(`/payslips/${p.id}`)).then((x) => x && setSlip(x))}>
            <strong>{p.period}</strong><div className="muted small">Net KES {kes(p.net_cents)}</div></div>)}
          {!own.loading && !(own.data ?? []).length && <Empty title="No released payslips yet" hint="A payslip appears after finance settles the run and HR releases it." />}</Card>
        <Card title={slip ? `Payslip ${slip.period}` : 'Payslip'} actions={slip && <button className="no-print" onClick={() => window.print()}>Print</button>}>
          {!slip ? <p className="muted">Select a payslip.</p> : <>
            <p><strong>{slip.full_name}</strong> · {slip.staff_no} · {slip.job_title} · KRA {slip.kra_pin} · <Badge>{b.profile}</Badge></p>
            <table><tbody><tr><th colSpan={2}>Earnings</th></tr>
              <Row k="Basic salary" v={b.basic} /><Row k="Taxable allowances" v={b.cashAllowances} /><Row k="Non-taxable allowances" v={b.nonTaxableCash} /><Row k="Benefits in kind (taxable, non-cash)" v={b.benefitsInKind} />
              <Row k="Reimbursements / per-diem" v={b.reimbursements} /><Row k="Other earnings" v={b.extraTaxableEarnings + b.extraNonTaxableEarnings} />
              <tr><td><strong>Gross pay</strong></td><td className="num"><strong>{kes(b.gross)}</strong></td></tr>
              <tr><th colSpan={2}>Deductions</th></tr>
              <Row k="NSSF" v={b.nssfEe} neg /><Row k="SHIF" v={b.shif} neg /><Row k="Affordable Housing Levy" v={b.ahlEe} neg /><Row k={`PAYE (taxable ${kes(b.taxable)}, charged ${kes(b.taxCharged)}, reliefs ${kes(b.personalRelief + b.insuranceRelief)})`} v={b.paye} neg />
              <Row k="Other deductions" v={b.otherDeductions} neg /><Row k="Benefit in kind (non-cash)" v={b.benefitsInKind} neg />
              <tr><td><strong>Net pay</strong></td><td className="num"><strong>KES {kes(slip.net_cents)}</strong></td></tr></tbody></table></>}</Card>
      </div>

      <Card title="P9A tax deduction card" actions={<div className="row no-print">
        {privileged && <select value={empId} onChange={(e) => setEmpId(+e.target.value)}><option value={0}>Employee…</option>{(emps.data ?? []).map((e: any) => <option key={e.id} value={e.id}>{e.staff_no} {e.full_name}</option>)}</select>}
        <input type="number" value={year} style={{ width: 90 }} onChange={(e) => setYear(+e.target.value)} />
        <button disabled={!card.data} onClick={() => api.download(`/p9a/${empId}/csv?year=${year}`, `P9A-${year}.csv`)}>CSV</button>
        <button disabled={!card.data} onClick={() => api.download(`/p9a/${empId}/pdf?year=${year}`, `P9A-${year}.pdf`)}>PDF</button></div>}>
        <Loading error={card.error} loading={card.loading && !!empId} />
        {card.data && (card.data.months.length === 0 ? <p className="muted">No {privileged ? 'approved' : 'released'} payroll for {year}.</p> : <div style={{ overflowX: 'auto' }}>
          <p className="small"><strong>{card.data.employee.name}</strong> · {card.data.employee.staffNo} · PIN {card.data.employee.kraPin}</p>
          <table><thead><tr>{P9_COLS.map(([, h]) => <th key={h} className={h === 'Month' ? '' : 'num'}>{h}</th>)}</tr></thead><tbody>
            {card.data.months.map((m: any) => <tr key={m.period}>{P9_COLS.map(([k]) => <td key={k} className={k === 'period' ? '' : 'num'}>{k === 'period' ? m[k] : kes(m[k])}</td>)}</tr>)}
            <tr><td><strong>Total</strong></td>{P9_COLS.slice(1).map(([k]) => <td key={k} className="num"><strong>{kes(card.data.totals[k])}</strong></td>)}</tr></tbody></table>
          <p className="muted small">{card.data.note}</p></div>)}
      </Card>
    </Page>
  );
}
