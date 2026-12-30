import type { Metadata } from 'next';
import { GeistMono } from 'geist/font/mono';
import { GeistSans } from 'geist/font/sans';
import './globals.css';

export const metadata: Metadata = {
  title: 'Kenya HRMS | Payroll that pays once, and can prove it',
  description: 'Kenya payroll with maker-checker approvals, hash-sealed bank files, retries that cannot double-pay, and statutory deductions from versioned rules. Book a demo.',
};

/** Applies the saved (or system) theme before first paint so there is no flash. */
const NO_FLASH = `try{var t=localStorage.getItem('lp_theme');if(t==='dark'||(!t&&matchMedia('(prefers-color-scheme: dark)').matches))document.documentElement.classList.add('dark')}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: NO_FLASH }} /></head>
      {/* Browser extensions (e.g. ColorZilla's cz-shortcut-listen) add attributes to <body> before hydration. */}
      <body className="min-h-[100dvh] antialiased" suppressHydrationWarning>{children}</body>
    </html>
  );
}
