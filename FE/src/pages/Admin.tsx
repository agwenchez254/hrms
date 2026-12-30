import { useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { Badge, Card, Hash, Loading, Page, useAction, useLoad } from '../ui';

const ROLES = ['SUPER_ADMIN', 'SYSTEM_ADMIN', 'HR_MANAGER', 'HR_OFFICER', 'LINE_MANAGER', 'PAYROLL_PREPARER', 'FINANCE_CHECKER', 'FINANCE_APPROVER', 'EMPLOYEE', 'AUDITOR'];

export function Admin() {
  const { can, me } = useAuth();
  const users = useLoad(() => (can('admin:users') ? api.get('/admin/users') : Promise.resolve([])));
  const cfg = useLoad(() => api.get('/config/statutory'));
  const audit = useLoad(() => (can('audit:read') ? api.get('/audit?limit=60') : Promise.resolve([])));
  const chain = useLoad(() => (can('audit:read') ? api.get('/audit/verify') : Promise.resolve(null)));
  const { run, banner } = useAction();
  const [prop, setProp] = useState({ key: 'SHIF', effectiveFrom: '', value: '', reason: '' });

  return (
    <Page title="Admin & audit" sub="Role assignment, versioned statutory rates (maker-checker) and the append-only audit trail">
      {banner}
      {can('admin:users') && <Card title="Users & roles"><Loading error={users.error} loading={users.loading} /><table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Active</th></tr></thead><tbody>
        {(users.data ?? []).map((u: any) => <tr key={u.id}><td>{u.full_name}</td><td>{u.email}</td>
          <td>{can('admin:role-assign') && u.id !== me?.id ? <select value={u.role} onChange={(e) => { const reason = prompt(`Reason for changing ${u.full_name} to ${e.target.value}?`); if (reason) run(() => api.put(`/admin/users/${u.id}/role`, { role: e.target.value, reason }), 'Role updated').then(users.reload); }}>{ROLES.map((r) => <option key={r}>{r}</option>)}</select> : <Badge>{u.role}</Badge>}</td>
          <td>{u.active ? <Badge tone="good">active</Badge> : <Badge tone="bad">disabled</Badge>}</td></tr>)}</tbody></table></Card>}

      <Card title="Statutory configuration (effective-dated, versioned)"><Loading error={cfg.error} loading={cfg.loading} />
        <table><thead><tr><th>Key</th><th>Effective from</th><th>Status</th><th>Value</th><th>Note</th><th /></tr></thead><tbody>
          {(cfg.data ?? []).map((c: any) => <tr key={c.id}><td><strong>{c.key}</strong></td><td>{c.effective_from}</td><td><Badge>{c.status}</Badge></td><td className="small"><code>{c.value_json.slice(0, 90)}{c.value_json.length > 90 ? '…' : ''}</code></td><td className="small muted">{c.source_note ?? c.reason}</td>
            <td>{c.status === 'PENDING' && can('admin:config:approve') && c.created_by !== me?.id && <div className="row"><button className="primary" onClick={() => { const reason = prompt('Approval note (cite circular)?'); if (reason) run(() => api.post(`/admin/config/statutory/${c.id}/decision`, { approve: true, reason }), 'Approved').then(cfg.reload); }}>Approve</button>
              <button className="danger" onClick={() => { const reason = prompt('Rejection reason?'); if (reason) run(() => api.post(`/admin/config/statutory/${c.id}/decision`, { approve: false, reason }), 'Rejected').then(cfg.reload); }}>Reject</button></div>}
              {c.status === 'PENDING' && c.created_by === me?.id && <span className="muted small">awaiting another admin</span>}</td></tr>)}</tbody></table>
        {can('admin:config:write') && <div className="row" style={{ marginTop: 12, alignItems: 'flex-start' }}>
          <select value={prop.key} onChange={(e) => setProp({ ...prop, key: e.target.value })}>{['PAYE', 'NSSF', 'SHIF', 'AHL', 'RELIEFS', 'NITA', 'REMITTANCE'].map((k) => <option key={k}>{k}</option>)}</select>
          <input type="date" value={prop.effectiveFrom} onChange={(e) => setProp({ ...prop, effectiveFrom: e.target.value })} />
          <textarea className="grow" rows={2} placeholder='JSON value, e.g. {"rate":0.0275,"minMonthly":30000,"deductibleFromTax":true}' value={prop.value} onChange={(e) => setProp({ ...prop, value: e.target.value })} />
          <input placeholder="Reason / circular ref" value={prop.reason} onChange={(e) => setProp({ ...prop, reason: e.target.value })} />
          <button className="primary" onClick={() => { let value; try { value = JSON.parse(prop.value); } catch { return alert('Value must be valid JSON'); } run(() => api.post('/admin/config/statutory', { key: prop.key, effectiveFrom: prop.effectiveFrom, value, reason: prop.reason }), 'Proposed — needs approval by another admin').then(cfg.reload); }}>Propose version</button></div>}
      </Card>

      {can('audit:read') && <Card title="Audit log" actions={chain.data && <Badge tone={chain.data.intact ? 'good' : 'bad'}>{chain.data.intact ? 'hash chain intact' : `chain broken at #${chain.data.firstBrokenId}`}</Badge>}>
        <table><thead><tr><th>#</th><th>When</th><th>Actor</th><th>Action</th><th>Entity</th><th>Reason</th><th>IP</th><th>Hash</th></tr></thead><tbody>
          {(audit.data ?? []).map((a: any) => <tr key={a.id}><td>{a.id}</td><td className="small">{a.ts.replace('T', ' ').slice(0, 19)}</td><td className="small">{a.actor_role ?? '—'} #{a.actor_id ?? ''}</td><td><strong className="small">{a.action}</strong></td><td className="small">{a.entity_type} {a.entity_id}</td><td className="small">{a.reason}</td><td className="small">{a.ip}</td><td><Hash h={a.hash} /></td></tr>)}</tbody></table></Card>}
    </Page>
  );
}
