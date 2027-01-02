import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import { withAuthNoStoreHeaders } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';

export async function GET(): Promise<NextResponse> {
  try {
    await connectToDatabase();
    const db = mongoose.connection.db;
    if (!db) {
      return withAuthNoStoreHeaders(
        NextResponse.json({ ok: false, status: 'unhealthy' }, { status: 503 })
      );
    }

    await db.admin().ping();
    return withAuthNoStoreHeaders(
      NextResponse.json({ ok: true, status: 'healthy' }, { status: 200 })
    );
  } catch {
    return withAuthNoStoreHeaders(
      NextResponse.json({ ok: false, status: 'unhealthy' }, { status: 503 })
    );
  }
}
