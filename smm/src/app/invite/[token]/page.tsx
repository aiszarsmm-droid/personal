import { Invite } from '@/ui/auth';
export default async function Page({ params }: { params: Promise<{ token: string }> }) { return <Invite token={(await params).token} />; }
