import { ThemeToggle } from './theme';
import { ArrowsClockwise, ChartBar, FileText, Laptop, ListChecks, Receipt, ShieldCheck, SignOut, SquaresFour, UsersThree } from '@phosphor-icons/react';
import { useState, type ElementType } from 'react';
import { BrowserRouter, Navigate, NavLink, Route, Routes } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useAuth } from './auth';
import { Admin } from './pages/Admin';
import { Assets } from './pages/Assets';
import { Dashboard } from './pages/Dashboard';
import { Onboarding } from './pages/Onboarding';
import { Payslips } from './pages/Payslips';
import { Reconciliation } from './pages/Reconciliation';
import { Reports } from './pages/Reports';
import { RunConsole, Runs } from './pages/Runs';
import { Staff } from './pages/Staff';

const DEMO = [['preparer', 'Payroll preparer'], ['checker', 'Finance checker'], ['approver', 'Finance approver'], ['hrm', 'HR manager'], ['hro', 'HR officer'],
  ['linemanager', 'Line manager'], ['alice', 'Employee'], ['auditor', 'Auditor'], ['superadmin', 'Super admin']];

function Login() {
  const { login } = useAuth();
  const [email, setEmail] = useState('preparer@demo.ke'), [password, setPassword] = useState('Passw0rd!'), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  return (
    <div className="grid min-h-[100dvh] grid-cols-1 lg:grid-cols-[6fr_minmax(440px,5fr)]">
      {/* Left: image panel (hidden below lg so small screens show only the form) */}
      <div className="relative hidden overflow-hidden bg-[#08120d] lg:block">
        <img src="/login-hero.svg" alt="Payroll documents sealed with a verified checkmark" className="absolute inset-0 size-full object-cover object-top" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#06100b] via-[#06100b]/70 to-transparent to-60%" />
        <div className="relative flex min-h-[100dvh] flex-col justify-end p-14 xl:p-16">
          <div className="max-w-[520px]">
            <p className="mb-3 font-mono text-[11px] uppercase tracking-[0.14em] text-emerald-300/90">Payroll control</p>
            <h2 className="text-[30px] font-semibold leading-[1.15] tracking-tight text-zinc-50">Every shilling paid once, approved twice, and on the record.</h2>
            <p className="mt-4 max-w-[46ch] text-[14px] leading-relaxed text-zinc-300/85">Maker-checker approvals, hash-sealed bank files, partial-failure retries that cannot double-pay, and Kenya statutory deductions from versioned rules.</p>
          </div>
        </div>
      </div>

      {/* Right: form */}
      <div className="relative flex items-center justify-center px-6 py-12 sm:px-14">
        <ThemeToggle className="absolute right-4 top-4" />
        <form className="w-full max-w-[380px]" onSubmit={(e) => { e.preventDefault(); setBusy(true); setErr(''); login(email, password).catch((x) => setErr(x.message)).finally(() => setBusy(false)); }}>
          <Brand />
          <h1 className="mt-10 text-[22px]">Sign in</h1>
          <p className="muted mb-6 mt-1">Use your work account to continue.</p>
          <label>Email<input value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" /></label>
          <label>Password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></label>
          {err && <p className="mb-3 text-[12.5px] text-destructive" role="alert">{err}</p>}
          <Button variant="default" size="default" className="h-9 w-full" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</Button>
          <p className="muted small mb-2 mt-8">Demo accounts <span className="opacity-60">· password </span><code>Passw0rd!</code></p>
          <div className="chips">{DEMO.map(([u, label]) => <button type="button" key={u} className="chip" onClick={() => setEmail(`${u}@demo.ke`)}>{label}</button>)}</div>
        </form>
      </div>
    </div>
  );
}

const Brand = () => (
  <div className="flex items-center gap-2.5">
    <div className="grid size-7 place-items-center rounded-lg bg-primary font-mono text-[13px] font-semibold text-primary-foreground">K</div>
    <span className="text-[14px] font-semibold tracking-tight">Kenya HRMS</span>
  </div>
);

const NAV: { to: string; label: string; icon: ElementType; perms?: string[] }[] = [
  { to: '/', label: 'Overview', icon: SquaresFour },
  { to: '/runs', label: 'Payroll runs', icon: Receipt, perms: ['payroll:read'] },
  { to: '/reconciliation', label: 'Reconciliation', icon: ArrowsClockwise, perms: ['payroll:read'] },
  { to: '/staff', label: 'Staff', icon: UsersThree, perms: ['staff:read'] },
  { to: '/onboarding', label: 'Onboarding', icon: ListChecks },
  { to: '/assets', label: 'Assets', icon: Laptop },
  { to: '/payslips', label: 'Payslips & P9A', icon: FileText },
  { to: '/reports', label: 'Statutory reports', icon: ChartBar, perms: ['report:statutory'] },
  { to: '/admin', label: 'Admin & audit', icon: ShieldCheck, perms: ['admin:users', 'audit:read', 'config:read'] },
];

function Shell() {
  const { me, can, logout, loading } = useAuth();
  if (loading) return <p className="muted p-8">Loading…</p>;
  if (!me) return <Login />;
  const initials = me.fullName.split(' ').map((p) => p[0]).slice(0, 2).join('');
  return (
    <div className="grid min-h-[100dvh] grid-cols-1 md:grid-cols-[232px_minmax(0,1fr)]">
      <aside className="flex flex-col border-b border-border bg-card px-3 py-4 md:sticky md:top-0 md:h-[100dvh] md:border-b-0 md:border-r">
        <div className="flex items-center justify-between px-2 pb-5"><Brand /><ThemeToggle /></div>
        <nav className="flex flex-1 flex-row gap-0.5 overflow-x-auto md:flex-col">
          {NAV.filter((n) => !n.perms || can(...n.perms)).map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => cn('flex items-center gap-2.5 rounded-md px-2.5 py-[7px] text-[13px] font-medium whitespace-nowrap transition-colors hover:no-underline',
              isActive ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-subtle hover:text-foreground')}>
              {({ isActive }) => <><Icon size={17} weight={isActive ? 'fill' : 'regular'} className={isActive ? 'text-primary' : ''} />{label}</>}
            </NavLink>))}
        </nav>
        <div className="mt-3 hidden items-center gap-2.5 border-t border-border px-2 pt-3 md:flex">
          <div className="grid size-8 shrink-0 place-items-center rounded-full bg-foreground text-[11px] font-medium tracking-wide text-background">{initials}</div>
          <div className="min-w-0 flex-1 leading-tight"><div className="truncate text-[13px] font-medium">{me.fullName}</div><div className="truncate text-[11px] text-muted-foreground">{me.role.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase())}</div></div>
          <Button variant="ghost" size="icon" onClick={logout} aria-label="Sign out" title="Sign out"><SignOut size={16} /></Button>
        </div>
      </aside>
      <main className="min-w-0 px-4 py-6 md:px-10 md:py-8">
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/runs" element={<Runs />} />
          <Route path="/runs/:id" element={<RunConsole />} />
          <Route path="/reconciliation" element={<Reconciliation />} />
          <Route path="/reconciliation/:id" element={<Reconciliation />} />
          <Route path="/staff" element={<Staff />} />
          <Route path="/onboarding" element={<Onboarding />} />
          <Route path="/assets" element={<Assets />} />
          <Route path="/payslips" element={<Payslips />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </main>
    </div>
  );
}

export default function App() { return <BrowserRouter><Shell /></BrowserRouter>; }
