import { useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { Badge, Card, Loading, Page, useAction, useLoad } from '../ui';

const TYPES = ['LAPTOP', 'MONITOR', 'PHONE', 'ACCESS_CARD', 'VEHICLE', 'OTHER'];

export function Assets() {
  const { can } = useAuth();
  const registry = can('asset:read-all', 'asset:read-team');
  const mine = useLoad(() => api.get('/me/assets'));
  const list = useLoad(() => (registry ? api.get('/assets') : Promise.resolve([])));
  const emps = useLoad(() => (can('asset:manage', 'asset:request') ? api.get('/employees') : Promise.resolve([])));
  const reqs = useLoad(() => (can('asset:request', 'asset:request-decide') ? api.get('/assets/requests') : Promise.resolve([])));
  const { run, banner } = useAction();
  const [detail, setDetail] = useState<any>(null);
  const [assignTo, setAssignTo] = useState(0);
  const [n, setN] = useState({ tag: '', serialNo: '', type: 'LAPTOP', makeModel: '', valueCents: 0 });
  const [rq, setRq] = useState({ employeeId: 0, assetType: 'LAPTOP', justification: '' });
  const reload = () => { mine.reload(); list.reload(); reqs.reload(); if (detail) open(detail.id); };
  const open = (id: number) => api.get(`/assets/${id}`).then(setDetail);
  const manage = can('asset:manage');
  const T = (p: any) => <Badge>{p}</Badge>;

  return (
    <Page title="Assets" sub="Serialized company equipment: assignment, handover, maintenance, transfers and return clearance">
      {banner}
      {(mine.data ?? []).length > 0 && <Card title="Assigned to me">
        <table><thead><tr><th>Tag</th><th>Asset</th><th>Condition when issued</th><th>Handover</th><th /></tr></thead><tbody>
          {mine.data.map((a: any) => <tr key={a.id}><td>{a.tag}</td><td>{a.type} · {a.make_model}</td><td>{a.condition_out}</td><td>{T(a.handover_status)}</td>
            <td>{a.handover_status === 'PENDING_ACCEPTANCE' && <div className="row"><button className="primary" onClick={() => run(() => api.post(`/assignments/${a.assignment_id}/accept`, { accept: true, note: 'Received in stated condition' }), 'Handover accepted').then(reload)}>Accept</button>
              <button className="danger" onClick={() => { const note = prompt('Why are you declining?'); if (note) run(() => api.post(`/assignments/${a.assignment_id}/accept`, { accept: false, note }), 'Declined').then(reload); }}>Decline</button></div>}</td></tr>)}</tbody></table></Card>}

      {registry && <div className="split" style={{ gridTemplateColumns: '1fr 380px' }}>
        <Card title="Asset registry"><Loading error={list.error} loading={list.loading} />
          <table><thead><tr><th>Tag</th><th>Type / model</th><th>Serial</th><th>Status</th><th>Holder</th></tr></thead><tbody>
            {(list.data ?? []).map((a: any) => <tr key={a.id} onClick={() => open(a.id)} style={{ cursor: 'pointer' }} className={detail?.id === a.id ? 'sel' : ''}>
              <td><strong>{a.tag}</strong></td><td>{a.type} · {a.make_model}</td><td className="small">{a.serial_no}</td><td>{T(a.status)}</td><td>{a.holder_name ?? <span className="muted">—</span>}{a.holder_name && <> {T(a.handover_status)}</>}</td></tr>)}</tbody></table>
          {manage && <div className="row" style={{ marginTop: 12 }}>
            <input placeholder="Tag" style={{ width: 90 }} value={n.tag} onChange={(e) => setN({ ...n, tag: e.target.value })} /><input placeholder="Serial no." style={{ width: 110 }} value={n.serialNo} onChange={(e) => setN({ ...n, serialNo: e.target.value })} />
            <select value={n.type} onChange={(e) => setN({ ...n, type: e.target.value })}>{TYPES.map((t) => <option key={t}>{t}</option>)}</select><input placeholder="Make / model" value={n.makeModel} onChange={(e) => setN({ ...n, makeModel: e.target.value })} />
            <button onClick={() => run(() => api.post('/assets', n), 'Asset registered').then(reload)}>Register asset</button></div>}</Card>

        <Card title={detail ? `${detail.tag} — ${detail.type}` : 'Asset details'}>
          {!detail ? <p className="muted">Select an asset.</p> : <>
            <p className="small">{detail.make_model} · {T(detail.status)} · condition: {detail.condition}</p>
            {manage && detail.status === 'AVAILABLE' && <div className="row"><select value={assignTo} onChange={(e) => setAssignTo(+e.target.value)}><option value={0}>Assign to…</option>{(emps.data ?? []).map((e: any) => <option key={e.id} value={e.id}>{e.full_name}</option>)}</select>
              <button className="primary" disabled={!assignTo} onClick={() => run(() => api.post(`/assets/${detail.id}/assign`, { employeeId: assignTo, conditionOut: detail.condition || 'Good' }), 'Assigned — awaiting handover acceptance').then(reload)}>Assign</button></div>}
            {manage && detail.assignment_id && <div className="row" style={{ marginTop: 8 }}>
              <button onClick={() => { const c = prompt('Condition on return?', 'Good'); if (c) run(() => api.post(`/assignments/${detail.assignment_id}/return`, { conditionIn: c }), 'Returned').then(reload); }}>Check in / return</button>
              <select value={assignTo} onChange={(e) => setAssignTo(+e.target.value)}><option value={0}>Transfer to…</option>{(emps.data ?? []).filter((e: any) => e.id !== detail.holder_id).map((e: any) => <option key={e.id} value={e.id}>{e.full_name}</option>)}</select>
              <button disabled={!assignTo} onClick={() => { const reason = prompt('Transfer reason?'); if (reason) run(() => api.post(`/assignments/${detail.assignment_id}/transfer`, { toEmployeeId: assignTo, condition: detail.condition, reason }), 'Transferred').then(reload); }}>Transfer</button></div>}
            {manage && <button style={{ marginTop: 8 }} onClick={() => { const d = prompt('Describe the repair / maintenance'); if (d) run(() => api.post(`/assets/${detail.id}/maintenance`, { kind: 'REPAIR', description: d }), 'Logged').then(reload); }}>Log repair</button>}
            <h4>History</h4>{detail.assignments.map((a: any) => <div key={a.id} className="small">{a.full_name}: {a.assigned_at?.slice(0, 10)} → {a.returned_at?.slice(0, 10) ?? 'now'} {T(a.handover_status)} {a.condition_in && `· returned: ${a.condition_in}`}</div>)}
            {detail.maintenance.map((m: any) => <div key={m.id} className="small">Maintenance · {m.kind}: {m.description} {m.closed_at ? '(closed)' : <button onClick={() => run(() => api.post(`/maintenance/${m.id}/close`), 'Closed').then(reload)}>Close</button>}</div>)}</>}
        </Card></div>}

      {can('asset:request') && <Card title="Request an asset for a direct report"><div className="row">
        <select value={rq.employeeId} onChange={(e) => setRq({ ...rq, employeeId: +e.target.value })}><option value={0}>Team member…</option>{(emps.data ?? []).map((e: any) => <option key={e.id} value={e.id}>{e.full_name}</option>)}</select>
        <select value={rq.assetType} onChange={(e) => setRq({ ...rq, assetType: e.target.value })}>{TYPES.map((t) => <option key={t}>{t}</option>)}</select>
        <input className="grow" placeholder="Justification" value={rq.justification} onChange={(e) => setRq({ ...rq, justification: e.target.value })} />
        <button className="primary" disabled={!rq.employeeId || rq.justification.length < 3} onClick={() => run(() => api.post('/assets/requests', rq), 'Request sent to HR').then(reload)}>Submit request</button></div></Card>}
      {can('asset:request', 'asset:request-decide') && (reqs.data ?? []).length > 0 && <Card title="Asset requests"><table><thead><tr><th>For</th><th>Type</th><th>Why</th><th>Status</th><th /></tr></thead><tbody>
        {reqs.data.map((q: any) => <tr key={q.id}><td>{q.employee_name}</td><td>{q.asset_type}</td><td>{q.justification}</td><td>{T(q.status)}</td>
          <td>{q.status === 'PENDING' && can('asset:request-decide') && <div className="row"><button className="primary" onClick={() => run(() => api.post(`/assets/requests/${q.id}/decide`, { approve: true, note: 'Approved' }), 'Approved').then(reload)}>Approve</button>
            <button className="danger" onClick={() => run(() => api.post(`/assets/requests/${q.id}/decide`, { approve: false, note: 'Rejected' }), 'Rejected').then(reload)}>Reject</button></div>}</td></tr>)}</tbody></table></Card>}
    </Page>
  );
}
