import { redirect } from 'next/navigation';
import { needsSetup } from '@/server/auth';
import { Setup } from '@/ui/auth';

export const dynamic = 'force-dynamic';
export default async function Page() { if (!(await needsSetup())) redirect('/login'); return <Setup />; }
