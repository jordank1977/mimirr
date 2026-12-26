import { NextRequest, NextResponse } from 'next/server'
import { clearAuthCookie, getTokenFromRequest } from '@/lib/middleware/auth.middleware'
import { withLogging } from '@/lib/middleware/logging.middleware'
import { db, pushSubscriptions, sessions } from '@/lib/db'
import { and, eq, gt } from 'drizzle-orm'
import crypto from 'crypto'

export const dynamic = 'force-dynamic'

async function logoutHandler(request: NextRequest) {
  const token = getTokenFromRequest(request)

  if (token) {
    const hashedToken = crypto.createHash('sha256').update(token).digest('hex')

    // Unlink this browser's push subscription so the next person on a shared device
    // never receives the previous user's alerts.
    const body = (await request.json().catch(() => null)) as { pushEndpoint?: unknown } | null
    const pushEndpoint =
      typeof body?.pushEndpoint === 'string' && body.pushEndpoint.startsWith('https://')
        ? body.pushEndpoint.slice(0, 2048)
        : null
    if (pushEndpoint) {
      const session = await db
        .select({ userId: sessions.userId })
        .from(sessions)
        .where(and(eq(sessions.token, hashedToken), gt(sessions.expiresAt, new Date())))
        .limit(1)
      if (session[0]) {
        await db
          .delete(pushSubscriptions)
          .where(
            and(
              eq(pushSubscriptions.endpoint, pushEndpoint),
              eq(pushSubscriptions.userId, session[0].userId)
            )
          )
      }
    }

    await db.delete(sessions).where(eq(sessions.token, hashedToken))
  }

  const response = NextResponse.json({ message: 'Logged out successfully' })
  clearAuthCookie(response)
  return response
}

export const POST = withLogging(logoutHandler)
