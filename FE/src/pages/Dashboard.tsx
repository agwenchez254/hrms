import { ArrowRight } from '@phosphor-icons/react';
import { Link } from 'react-router-dom';
import { api, kes } from '../api';
import { useAuth } from '../auth';
import { Badge, Card, Empty, Page, Progress, useLoad } from '../ui';

const NEXT: Record<string, string> = {
  DRAFT: 'Compute and lock the run (payroll preparer or HR manager).', LOCKED: 'Generate the bank file (payroll preparer or HR manager).', PENDING_APPROVAL: 'Awaiting checker, then approver signatures (finance).',
  SIGNED_APPROVED: 'Finance to mark the file as dispatched to the bank.', SENT_TO_BANK_AWAITING_DISBURSEMENT: 'Finance to log the bank settlement report.',
  PARTIALLY_SETTLED: 'Failed lines need correction and a retry batch.', SETTLED: 'HR to release payslips.', RELEASED: 'Complete.' };

export function Dashboard() {
  const { me, can } = useAuth();
  const runs = useLoad(() => (can('payroll:read') ? api.get('/payroll/runs') : Promise.resolve([])));
  const notes = useLoad(() => api.get('/me/notifications'));
  const ob = useLoad(() => api.get('/onboarding/checklists'));
  const latest = (runs.data ?? [])[0];
  return (
    <Page title={`Good day, ${me?.fullName.split(' ')[0]}`} sub={`Signed in as ${me?.role.replace(/_/g, ' ').toLowerCase()}.`}>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.6fr_1fr]">
        <div>
          {latest ? (
            <Card title="Latest payroll run" actions={<Badge>{latest.status}</Badge>}>
              <div className="flex flex-wrap items-end justify-between gap-6">
                <div><div className="muted small">Period</div><div className="stat mb-0">{latest.period}</div></div>
                <div><div className="muted small">Net payable, KES</div><div className="stat mb-0">{kes(latest.total_net_cents)}</div></div>
                <div><div className="muted small">Staff</div><div className="stat mb-0">{latest.line_count}</div></div>
              </div>
              <p className="muted mt-5 border-t border-border pt-4">{NEXT[latest.status]}</p>
              <Link to={`/runs/${latest.id}`} className="mt-3 inline-flex items-center gap-1.5">Open run console <ArrowRight size={14} /></Link>
            </Card>) : can('payroll:read') ? <Card title="Payroll"><Empty title="No payroll runs yet" /></Card> : null}
          <Card title="Your access">
            <div className="row">{(me?.permissions ?? []).map((p) => <code key={p}>{p}</code>)}
              {!me?.permissions.length && <span className="muted">Self-service: payslips, P9A, assigned assets and onboarding progress.</span>}</div>
          </Card>
        </div>
        <div>
          <Card title="Onboarding" actions={<Link to="/onboarding" className="small">View all</Link>}>
            {(ob.data ?? []).length ? <div className="space-y-4">{(ob.data ?? []).slice(0, 4).map((c: any) => <div key={c.id}><div className="mb-1.5 text-[13px] font-medium">{c.employee_name}</div><Progress pct={c.progress.percent} /></div>)}</div>
              : <Empty title="Nothing in progress" />}
          </Card>
          <Card title="Notifications">
            {(notes.data ?? []).length ? <ul className="divide-y divide-border">{(notes.data ?? []).slice(0, 5).map((n: any) => <li key={n.id} className="py-2 text-[13px]">{n.title}</li>)}</ul> : <Empty title="You are all caught up" />}
          </Card>
        </div>
      </div>
    </Page>
  );
}
