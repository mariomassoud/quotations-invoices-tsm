import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Ask } from '@/components/Ask';
import { Message } from '@/components/Message';
import { Shell } from '@/components/Nav';
import './globals.css';

export const metadata: Metadata = { title: 'TSM Quotations' };

// Runs before the page shows, so it doesn't flash in the wrong colors
const CHOICES = `try {
  var root = document.documentElement;
  root.setAttribute('data-theme', localStorage.getItem('quotations-theme') || 'light');
  root.setAttribute('data-menu', innerWidth < 768 ? 'closed' : localStorage.getItem('quotations-menu') || 'open');
} catch (e) {}`;

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-theme="light" data-menu="open" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: CHOICES }} /></head>
      <body>
        <Shell>{children}</Shell>
        <Ask />
        <Message />
      </body>
    </html>
  );
}
