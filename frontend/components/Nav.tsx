'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { type MouseEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { Icon, type IconName } from '@/components/Icon';
import { PasswordDialog } from '@/components/PasswordDialog';
import { watchGmail } from '@/lib/gmailNews';
import { api, okToLeave, sayError, unsaved } from '@/lib/api';
import type { Company } from '@/lib/types';

const SECTIONS: { name: string; links: [string, string, IconName][] }[] = [
  { name: 'Quotations', links: [['/', 'All quotations', 'file'], ['/quotes/new', 'New quotation', 'filePlus']] },
  { name: 'Invoices', links: [['/invoices', 'All invoices', 'receipt'], ['/invoices/new', 'New invoice', 'filePlus']] },
  { name: 'Datasets', links: [['/clients', 'Clients', 'users'], ['/stores', 'Stores', 'store']] },
  { name: 'Admin', links: [['/company', 'Company details', 'building']] },
];
const SYSTEM = 'https://system.totalsitemanagement.com';
const PHONE = 768;

/** Remembers a choice in this browser. The script in the layout puts it back before the page shows. */
function setChoice(name: 'theme' | 'menu', value: string) {
  document.documentElement.setAttribute(`data-${name}`, value);
  try { localStorage.setItem(`quotations-${name}`, value); } catch { /* private window */ }
}
const toggleMenu = () =>
  setChoice('menu', document.documentElement.getAttribute('data-menu') === 'closed' ? 'open' : 'closed');
const toggleTheme = () =>
  setChoice('theme', document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');

const withoutLegal = (name: string) => name.replace(/,?\s+(llc|inc|corp|ltd)\.?$/i, '');
const initials = (name: string) => name.split(/\s+/).map((word) => word[0] ?? '').join('').slice(0, 4).toUpperCase();

/** The top bar, the menu and the page, laid out like the Total Site Management system. */
export function Shell({ children }: { children: ReactNode }) {
  return usePathname() === '/login' ? children : <SignedIn>{children}</SignedIn>;
}

interface Me {
  open: boolean; // nobody has to sign in yet
  name: string;
  email: string;
}

/** Shows nothing until it's clear who is signed in. If nobody is, api() opens the sign-in page. */
function SignedIn({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [starting, setStarting] = useState(false);
  useEffect(() => {
    let stopped = false;
    // The back end can take a minute to start after npm run dev: keep waiting until it answers
    const ask = async () => {
      while (!stopped) {
        try {
          const answer = await api<Me>('/auth/me');
          if (!stopped) setMe(answer);
          return;
        } catch (error) {
          if (!(error as Error).message.startsWith("Can't reach the back end")) { sayError(error); return; }
          if (!stopped) setStarting(true);
        }
      }
    };
    void ask();
    return () => { stopped = true; };
  }, []);
  if (me) return <Frame me={me}>{children}</Frame>;
  return <p className="waiting" role="status">{starting ? 'The app is still starting. This page opens by itself when it is ready…' : 'Loading…'}</p>;
}

function Frame({ me, children }: { me: Me; children: ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const page = useRef<HTMLElement>(null);
  const [company, setCompany] = useState('');
  const [changing, setChanging] = useState(false);

  useEffect(() => watchGmail((to) => router.push(to)), [router]);
  useEffect(() => {
    const load = () => { api<Company>('/company').then(({ name }) => setCompany(withoutLegal(name))).catch(() => undefined); };
    load();
    window.addEventListener('company', load); // sent when the company details change
    return () => window.removeEventListener('company', load);
  }, []);
  const lastPath = useRef(path);
  useEffect(() => {
    const from = lastPath.current;
    lastPath.current = path;
    page.current?.scrollTo(0, 0);
    // Saving a new quotation only changes its address, so the page stays still then
    if (from === path || from === '/quotes/new' || from === '/invoices/new') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    page.current?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' });
  }, [path]);

  const go = async (event: MouseEvent, href: string) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (window.innerWidth < PHONE) setChoice('menu', 'closed');
    if (!unsaved.now) return;
    event.preventDefault();
    if (!await okToLeave()) return;
    unsaved.now = false;
    router.push(href);
  };
  const signOut = async () => {
    if (!await okToLeave()) return;
    try {
      await api('/auth/logout', 'POST');
      unsaved.now = false;
      window.location.assign('/login');
    } catch (error) { sayError(error); }
  };
  const current = (href: string) => path === href || (!path.endsWith('/new')
    && ((href === '/' && path.startsWith('/quotes/')) || (href === '/invoices' && path.startsWith('/invoices/'))));
  const list: [string, string] | null = path.startsWith('/quotes/') ? ['/', 'Quotations']
    : path.startsWith('/invoices/') ? ['/invoices', 'Invoices'] : null;

  return (
    <div className="shell">
      <header className="topbar">
        <button type="button" className="tool" aria-label="Show or hide the menu" onClick={toggleMenu}><Icon name="menu" size={18} /></button>
        <span className="divider" />
        <Link href="/" className="brand" onClick={(e) => go(e, '/')}>
          {company && <b>{initials(company)}</b>}<span>{company || 'Quotations'}</span>
        </Link>
        {list && (
          <nav className="crumbs" aria-label="Breadcrumb">
            <Link href={list[0]} onClick={(e) => go(e, list[0])}>{list[1]}</Link>
            <Icon name="right" size={14} />
            <span>{path.endsWith('/new') ? 'New' : 'Edit'}</span>
          </nav>
        )}
        <div className="topbar-end">
          <button type="button" className="tool theme" aria-label="Switch between light and dark" title="Light or dark" onClick={toggleTheme}>
            <Icon name="moon" size={18} /><Icon name="sun" size={18} />
          </button>
          <Link href="/company" className="tool" aria-label="Company details" title="Company details" onClick={(e) => go(e, '/company')}>
            <Icon name="settings" size={18} />
          </Link>
          <a className="system" href={SYSTEM} target="_blank" rel="noreferrer">Open system<Icon name="external" size={14} /></a>
          {!me.open && (
            <button type="button" className="tool" title={`Sign out ${me.name || me.email}`} aria-label="Sign out" onClick={signOut}>
              <Icon name="signOut" size={18} />
            </button>
          )}
        </div>
      </header>
      <button type="button" className="menu-shade" aria-label="Close the menu" onClick={toggleMenu} />
      <aside className="menu">
        <nav>
          {SECTIONS.map((section) => (
            <div key={section.name}>
              <h2>{section.name}</h2>
              {section.links.map(([href, name, icon]) => (
                <Link key={href} href={href} onClick={(e) => go(e, href)} aria-current={current(href) ? 'page' : undefined}>
                  <Icon name={icon} size={14} />{name}
                </Link>
              ))}
              {section.name === 'Admin' && !me.open && (
                <button type="button" onClick={() => setChanging(true)}><Icon name="key" size={14} />Change password</button>
              )}
            </div>
          ))}
        </nav>
      </aside>
      <main ref={page}>{children}</main>
      {changing && <PasswordDialog email={me.email} onClose={() => setChanging(false)} />}
    </div>
  );
}
