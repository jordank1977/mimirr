import { NextRequest, NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { requireAuth, handleAuthError } from '@/lib/middleware/auth.middleware'
import { AuthService } from '@/lib/services/auth.service'
import { NotificationService } from '@/lib/services/notification.service'
import { db, pushSubscriptions } from '@/lib/db'
import { withLogging } from '@/lib/middleware/logging.middleware'
import { getPublicKindleInfo } from '@/lib/services/kindle/kindle-config'

export const dynamic = 'force-dynamic'

async function sessionHandler(request: NextRequest) {
  try {
    const payload = await requireAuth(request)
    const [user, kindle, notifSettings, userRules, deviceRows] = await Promise.all([
      AuthService.getUserById(payload.userId),
      getPublicKindleInfo(),
      NotificationService.getSettings(),
      NotificationService.getUserRules(payload.userId),
      db
        .select({ id: pushSubscriptions.id })
        .from(pushSubscriptions)
        .where(eq(pushSubscriptions.userId, payload.userId)),
    ])

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 })
    }

    return NextResponse.json({
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        displayName: user.displayName,
        role: user.role,
        kindleEmail: user.kindleEmail ?? null,
        autoSendToKindle: Boolean(user.autoSendToKindle),
      },
      kindle,
      push: {
        serverEnabled: notifSettings?.pushEnabled !== false,
        userEnabled: userRules.pushEnabled,
        deviceIds: deviceRows.map((d) => d.id),
      },
    })
  } catch (error) {
    return handleAuthError(error)
  }
}

export const GET = withLogging(sessionHandler)
