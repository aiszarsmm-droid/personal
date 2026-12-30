import { ReportPage } from '@/ui/reports';
export default async function Page({ params }: { params: Promise<{ id: string }> }) { return <ReportPage id={(await params).id} />; }
