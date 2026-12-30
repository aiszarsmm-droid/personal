import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { COOKIE, getCtx, needsSetup } from '@/server/auth';
import { Shell } from '@/ui/shell';

export const dynamic = 'force-dynamic';
export default async function AppLayout({ children }: { children: ReactNode }) {
  if (await needsSetup()) redirect('/setup');
  if (!(await getCtx((await cookies()).get(COOKIE)?.value))) redirect('/login');
  return <Shell>{children}</Shell>;
}
