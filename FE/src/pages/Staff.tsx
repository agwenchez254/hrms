import { useState } from 'react';
import { api, kes } from '../api';
import { useAuth } from '../auth';
import { Badge, Card, Loading, Page, useAction, useLoad } from '../ui';

export function Staff() {
  const { can } = useAuth();
  const list = useLoad(() => api.get('/employees'));
  const { run, banner } = useAction();
  const [sel, setSel] = useState<any>(null);
  const contracts = useLoad(() => (sel ? api.get(`/employees/${sel.id}/contracts`) : Promise.resolve([])), [sel?.id]);
  const clearance = useLoad(() => (sel && sel.status === 'OFFBOARDING' && can('offboarding:manage') ? api.get(`/employees/${sel.id}/clearance`) : Promise.resolve(null)), [sel?.id]);
  const [c, setC] = useState({ effectiveFrom: new Date().toISOString().slice(0, 10), basic: 0, payProfile: 'WITH_ALLOWANCES', houseAllowance: 0, reason: '' });

  const addContract = () => run(() => api.post(`/employees/${sel.id}/contracts`, { effectiveFrom: c.effectiveFrom, basicCents: Math.round(c.basic * 100), payProfile: c.payProfile, reason: c.reason,
    allowances: c.houseAllowance ? [{ name: 'House allowance', kind: 'CASH', amountCents: Math.round(c.houseAllowance * 100), taxable: true, pensionable: false }] : [] }), 'New contract version saved').then(contracts.reload);

  return (
    <Page title="Staff" sub="Profiles, contracts and allowance structures (effective-dated)">
      {banner}<Loading error={list.error} loading={list.loading} />
      <div className="split" style={{ gridTemplateColumns: '1fr 420px' }}>
        <Card><table><thead><tr><th>No.</th><th>Name</th><th>Title</th><th>Status</th><th>Bank</th></tr></thead><tbody>
          {(list.data ?? []).map((e: any) => <tr key={e.id} className={sel?.id === e.id ? 'sel' : ''} style={{ cursor: 'pointer' }} onClick={() => setSel(e)}>
            <td>{e.staff_no}</td><td>{e.full_name}</td><td>{e.job_title}</td><td><Badge>{e.status}</Badge></td><td className="small">{e.bank_name} {e.account_no}</td></tr>)}</tbody></table></Card>
        <Card title={sel ? sel.full_name : 'Contract details'}>
          {!sel ? <p className="muted">Select an employee.</p> : <>
            {sel.status === 'OFFBOARDING' && clearance.data && <div className="banner err" style={{ cursor: 'default' }}>Final pay on hold — {clearance.data.outstandingAssets.length} asset(s) outstanding
              {clearance.data.outstandingAssets.map((a: any) => <div key={a.asset_id}>• {a.tag} {a.type}</div>)}
              {can('offboarding:manage') && <button disabled={clearance.data.outstandingAssets.length > 0} onClick={() => run(() => api.post(`/employees/${sel.id}/offboarding/clear`, { note: 'All assets returned' }), 'Final pay cleared').then(list.reload)}>Grant clearance</button>}</div>}
            {can('offboarding:manage') && sel.status !== 'OFFBOARDING' && <button className="danger" onClick={() => { const d = prompt('Last working day (YYYY-MM-DD)?'); const reason = d && prompt('Reason for offboarding?'); if (d && reason) run(() => api.post(`/employees/${sel.id}/offboarding/start`, { endDate: d, reason }), 'Offboarding started').then(list.reload); }}>Start offboarding</button>}
            <h4>Contracts</h4>
            {(contracts.data ?? []).map((k: any) => <div key={k.id} className="small" style={{ marginBottom: 8 }}><strong>{k.effective_from}</strong> → {k.effective_to ?? 'open'} · basic KES {kes(k.basic_cents)} · <Badge>{k.pay_profile}</Badge>
              {k.allowances.map((a: any) => <div key={a.id} className="muted">  {a.name} ({a.kind}) {kes(a.amount_cents)}{a.taxable ? '' : ' non-taxable'}</div>)}</div>)}
            {can('contract:write') && <><h4>New contract version</h4>
              <label>Effective from<input type="date" value={c.effectiveFrom} onChange={(e) => setC({ ...c, effectiveFrom: e.target.value })} /></label>
              <label>Basic (KES)<input type="number" value={c.basic} onChange={(e) => setC({ ...c, basic: +e.target.value })} /></label>
              <label>Pay profile<select value={c.payProfile} onChange={(e) => setC({ ...c, payProfile: e.target.value })}><option>WITH_ALLOWANCES</option><option>WITHOUT_ALLOWANCES</option></select></label>
              <label>House allowance (KES, taxable)<input type="number" value={c.houseAllowance} onChange={(e) => setC({ ...c, houseAllowance: +e.target.value })} /></label>
              <label>Reason (audited)<input value={c.reason} onChange={(e) => setC({ ...c, reason: e.target.value })} /></label>
              <button className="primary" disabled={!c.basic || c.reason.length < 5} onClick={addContract}>Save contract</button></>}</>}
        </Card>
      </div>
    </Page>
  );
}
