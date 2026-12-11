import { handlePatchNotes } from '@/lib/server/tetr-tools';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const GET = handlePatchNotes;
export const POST = handlePatchNotes;
export const DELETE = handlePatchNotes;
