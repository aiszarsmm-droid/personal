import { SharedReport } from '@/ui/report-view';
export default async function Page({ params }: { params: Promise<{ token: string }> }) { return <SharedReport token={decodeURIComponent((await params).token)} />; }
