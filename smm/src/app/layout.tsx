import './globals.css';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = { title: 'SMM-платформа', icons: '/icon.svg', robots: { index: false, follow: false } };
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#eaf4fb' };
export default function Root({ children }: { children: ReactNode }) {
  return <html lang="ru"><body>{children}</body></html>;
}
