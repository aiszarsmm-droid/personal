import { handle } from '@/server/routes';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;
const h = async (req: Request, { params }: { params: Promise<{ path: string[] }> }) => handle(req, (await params).path);
export { h as GET, h as POST, h as PATCH, h as DELETE };
