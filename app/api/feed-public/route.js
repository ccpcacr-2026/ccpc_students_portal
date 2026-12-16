// Newsfeed posts that an Admin marked public. No sign-in: this is what public/news.html shows.
import { NextResponse } from 'next/server';
import { publicPosts } from '../../../lib/feed-core.mjs';

export const dynamic = 'force-dynamic';

export async function GET(req) {
  try {
    return NextResponse.json({ posts: await publicPosts(new URL(req.url).searchParams.get('post')) });
  } catch (e) {
    console.error('[feed-public]', e.message);
    return NextResponse.json({ posts: [] }, { status: 503 });
  }
}
