// NCTB Books, read only. An Admin renews the list in the teachers portal (teacher_staff.nctb_books).
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const key = process.env.SUPABASE_SERVICE_KEY;
    const res = await fetch(`${process.env.SUPABASE_URL}/rest/v1/nctb_books?undone=is.false&order=id.desc&limit=1&select=year,books,sessions,source_url`, {
      cache: 'no-store', headers: { apikey: key, Authorization: `Bearer ${key}`, 'Accept-Profile': 'teacher_staff' },
    });
    if (!res.ok) throw new Error(`nctb_books failed: ${res.status}`);
    const [now] = await res.json();
    return NextResponse.json({ result: 'success', ...(now || {}) }, { headers: { 'Cache-Control': 'public, max-age=600' } });
  } catch (e) {
    console.error('[api/nctb-books]', e);
    return NextResponse.json({ result: 'error' }, { status: 500 });
  }
}
