// Newsfeed for students. The rules live in lib/feed-core.mjs (identical in the staff portal).
import { NextResponse } from 'next/server';
import { handleFeed } from '../../../lib/feed-core.mjs';
import { sessionFrom } from '../../../lib/portal-guard.mjs';

async function classTeachers(student) {
  const res = await fetch(`${process.env.SUPABASE_URL}/rest/v1/class_teacher_assignments?class=eq.${encodeURIComponent(student.class || '')}&section=eq.${encodeURIComponent(student.section || '')}&select=user_id,extra_criteria`, {
    cache: 'no-store',
    headers: { apikey: process.env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}`, 'Accept-Profile': 'student' },
  });
  if (!res.ok) return [];
  const rows = await res.json();
  return rows
    .filter(r => Object.entries(r.extra_criteria || {}).every(([k, v]) => String(student[k] ?? '').trim() === String(v).trim()))
    .map(r => r.user_id);
}

// The same rule as the My class tab (get_student_forum_posts in api/portal).
async function visibleClassPosts(id, rows) {
  const res = await fetch(`${process.env.SUPABASE_URL}/rest/v1/students_data?student_id=eq.${encodeURIComponent(id)}&select=class,section`, {
    cache: 'no-store',
    headers: { apikey: process.env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}`, 'Accept-Profile': 'student' },
  });
  if (!res.ok) return [];
  const mine = (await res.json())[0];
  if (!mine?.class) return [];
  return rows.filter(p => {
    const a = p.audience || {};
    if (a.class !== mine.class) return false;
    if (a.mode === 'students') return (a.student_ids || []).map(String).includes(String(id));
    if (a.mode === 'class_section') return !mine.section || !a.section || a.section === mine.section;
    return true;
  });
}

export async function POST(req) {
  const who = sessionFrom(req);
  if (!who || who.role !== 'student') {
    return NextResponse.json({ result: 'error', code: 'signin', message: 'Please refresh the page and sign in again.' }, { status: 401 });
  }
  let body = null;
  try { body = await req.json(); } catch { return NextResponse.json({ result: 'error', message: 'Bad request' }, { status: 400 }); }
  const me = { id: 'student:' + who.id, kind: 'student', isAdmin: false, roles: [], approversFor: classTeachers, visibleClassPosts: rows => visibleClassPosts(who.id, rows) };
  return NextResponse.json(await handleFeed(me, body?.action, body?.payload));
}
