import { useState } from 'react';
import { api, kes } from '../api';
import { Card, Loading, Page, useLoad } from '../ui';

export function Reports() {
  const runs = useLoad(() => api.get('/payroll/runs'));
  const [runId, setRunId] = useState(0);
  const rep = useLoad(() => (runId ? api.get(`/reports/paye/${runId}`) : Promise.resolve(null)), [runId]);
  const r = rep.data?.remittance;
  return (
    <Page title="Statutory reports" sub="PAYE schedule, employer remittance summary (PAYE · NSSF · SHIF · AHL · NITA)">
      <Card title="Pay period" actions={<select value={runId} onChange={(e) => setRunId(+e.target.value)}><option value={0}>Select run…</option>{(runs.data ?? []).map((x: any) => <option key={x.id} value={x.id}>{x.period} — {x.status}</option>)}</select>}>
        <Loading error={rep.error} loading={rep.loading && !!runId} />
        {r && <>
          <table><thead><tr><th>Levy</th><th className="num">Employee</th><th className="num">Employer</th><th className="num">Total</th><th>Due</th></tr></thead><tbody>
            <tr><td>PAYE (KRA / iTax)</td><td className="num">{kes(r.paye)}</td><td className="num">—</td><td className="num">{kes(r.paye)}</td><td>{r.dueDate}</td></tr>
            <tr><td>NSSF</td><td className="num">{kes(r.nssfEmployee)}</td><td className="num">{kes(r.nssfEmployer)}</td><td className="num">{kes(r.nssfEmployee + r.nssfEmployer)}</td><td>{r.dueDate}</td></tr>
            <tr><td>SHIF (SHA)</td><td className="num">{kes(r.shif)}</td><td className="num">—</td><td className="num">{kes(r.shif)}</td><td>{r.dueDate}</td></tr>
            <tr><td>Affordable Housing Levy</td><td className="num">{kes(r.ahlEmployee)}</td><td className="num">{kes(r.ahlEmployer)}</td><td className="num">{kes(r.ahlEmployee + r.ahlEmployer)}</td><td>{r.dueDate}</td></tr>
            <tr><td>NITA</td><td className="num">—</td><td className="num">{kes(r.nita)}</td><td className="num">{kes(r.nita)}</td><td>{r.dueDate}</td></tr></tbody></table>
          <div className="row" style={{ marginTop: 12 }}><button onClick={() => api.download(`/reports/paye/${runId}/csv`, `PAYE-${rep.data.run.period}.csv`)}>PAYE schedule CSV</button>
            <button onClick={() => api.download(`/reports/remittance/${runId}/csv`, `Remittance-${rep.data.run.period}.csv`)}>Remittance summary CSV</button></div></>}
      </Card>
      {rep.data && <Card title="PAYE schedule"><table><thead><tr><th>Staff</th><th>Name</th><th>KRA PIN</th><th className="num">Gross</th><th className="num">Taxable</th><th className="num">Tax charged</th><th className="num">Reliefs</th><th className="num">PAYE</th></tr></thead><tbody>
        {rep.data.rows.map((x: any) => <tr key={x.id}><td>{x.staff_no}</td><td>{x.full_name}</td><td>{x.kra_pin}</td><td className="num">{kes(x.b.gross)}</td><td className="num">{kes(x.b.taxable)}</td><td className="num">{kes(x.b.taxCharged)}</td><td className="num">{kes(x.b.personalRelief + x.b.insuranceRelief)}</td><td className="num">{kes(x.b.paye)}</td></tr>)}</tbody></table></Card>}
    </Page>
  );
}
