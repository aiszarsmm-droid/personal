import { redirect } from 'next/navigation';
import { needsSetup } from '@/server/auth';
import { mailReady } from '@/server/mail';
import { Login } from '@/ui/auth';

export const dynamic = 'force-dynamic';
export default async function Page() { if (await needsSetup()) redirect('/setup'); return <Login mail={mailReady()} />; }
