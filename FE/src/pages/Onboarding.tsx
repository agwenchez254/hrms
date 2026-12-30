import { useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge, Card, Empty, Loading, Page, Progress, useAction, useLoad } from '../ui';

/** Interactive onboarding checklist. Each checkbox persists immediately (optimistic UI, rolled back on error). */
export function Onboarding() {
  const { me, can } = useAuth();
  const lists = useLoad(() => api.get('/onboarding/checklists'));
  const emps = useLoad(() => (can('onboarding:checklist:manage') ? api.get('/employees') : Promise.resolve([])));
  const tpls = useLoad(() => (can('onboarding:checklist:manage') ? api.get('/onboarding/templates') : Promise.resolve([])));
  const { run, banner } = useAction();
  const [sel, setSel] = useState<number | null>(null);
  const [newItem, setNewItem] = useState('');
  const [form, setForm] = useState({ employeeId: 0, templateId: 0 });
  const current = (lists.data ?? []).find((c: any) => c.id === sel) ?? (lists.data ?? [])[0];

  const toggle = async (item: any) => {
    const next = !item.checked;
    lists.setData((lists.data ?? []).map((c: any) => c.id !== current.id ? c : { ...c, items: c.items.map((i: any) => i.id === item.id ? { ...i, checked: next ? 1 : 0, checked_by: me!.id, checked_by_name: me!.fullName, checked_at: new Date().toISOString() } : i) }));
    const r = await run(() => api.patch(`/onboarding/items/${item.id}/check`, { checked: next }));
    lists.reload(); // server is the source of truth for %, checked_by/at and completion
    return r;
  };
  const canTick = (i: any) => can('onboarding:checklist:manage') || i.assignee_user_id === me?.id;

  return (
    <Page title="Onboarding checklists" sub="Line managers track new-joiner tasks; ticks are saved instantly with who/when">
      {banner}<Loading error={lists.error} loading={lists.loading} />
      {can('onboarding:checklist:manage') && (
        <Card title="Create checklist for a new joiner"><div className="row">
          <select value={form.employeeId} onChange={(e) => setForm({ ...form, employeeId: +e.target.value })}><option value={0}>Employee…</option>{(emps.data ?? []).map((e: any) => <option key={e.id} value={e.id}>{e.staff_no} {e.full_name}</option>)}</select>
          <select value={form.templateId} onChange={(e) => setForm({ ...form, templateId: +e.target.value })}><option value={0}>No template (custom only)</option>{(tpls.data ?? []).map((t: any) => <option key={t.id} value={t.id}>{t.name} ({t.items.length} items)</option>)}</select>
          <button className="primary" disabled={!form.employeeId} onClick={() => run(() => api.post('/onboarding/checklists', { employeeId: form.employeeId, templateId: form.templateId || undefined }), 'Checklist created').then(lists.reload)}>Create</button></div></Card>)}
      <div className="split">
        <div>{(lists.data ?? []).map((c: any) => (
          <div key={c.id} className={`list-item ${current?.id === c.id ? 'sel' : ''}`} onClick={() => setSel(c.id)}>
            <div className="row"><strong className="grow">{c.employee_name}</strong><Badge>{c.status}</Badge></div><Progress pct={c.progress.percent} />
            <span className="muted small">{c.progress.done}/{c.progress.total} done</span></div>))}
          {!lists.loading && !(lists.data ?? []).length && <Empty title="No checklists yet" hint="Create one for a new joiner using a template; items you tick are saved instantly." />}</div>
        {current && <Card title={<>{current.employee_name} <span className="muted small">{current.staff_no}</span></>} actions={<Progress pct={current.progress.percent} />}>
          {current.items.map((i: any) => (
            <div key={i.id} className={`check-row ${i.checked ? 'done' : ''}`}>
              <Checkbox checked={!!i.checked} disabled={!canTick(i)} onCheckedChange={() => toggle(i)} aria-label={i.title} />
              <div className="grow"><div className="t">{i.title}</div>
                <div className="muted small">{i.assignee_name ? `Assignee: ${i.assignee_name}` : 'Unassigned'}{i.due_date ? ` · due ${i.due_date}` : ''}{i.checked ? ` · checked by ${i.checked_by_name} at ${String(i.checked_at).replace('T', ' ').slice(0, 16)}` : ''}</div></div></div>))}
          {can('onboarding:checklist:manage') && <div className="row" style={{ marginTop: 12 }}><input className="grow" placeholder="Add custom item…" value={newItem} onChange={(e) => setNewItem(e.target.value)} />
            <button disabled={!newItem} onClick={() => run(() => api.post(`/onboarding/checklists/${current.id}/items`, { title: newItem })).then(() => { setNewItem(''); lists.reload(); })}>Add item</button></div>}
        </Card>}
      </div>
    </Page>
  );
}
