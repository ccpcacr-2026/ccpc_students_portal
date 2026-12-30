// Value of the day, read only. The list is kept in the teachers portal; the database picks the day's value.
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const key = process.env.SUPABASE_SERVICE_KEY;
    const res = await fetch(`${process.env.SUPABASE_URL}/rest/v1/rpc/todays_value`, {
      method: 'POST', cache: 'no-store', body: '{}',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Profile': 'teacher_staff', 'Content-Type': 'application/json' },
    });
    if (!res.ok) throw new Error(`todays_value failed: ${res.status}`);
    return NextResponse.json({ result: 'success', value: await res.json() });
  } catch (e) {
    console.error('[api/daily-value]', e);
    return NextResponse.json({ result: 'error' }, { status: 500 });
  }
}
