import { NextRequest, NextResponse } from 'next/server'
import { withLogging } from '@/lib/middleware/logging.middleware'
import { requireAuth, AuthError, handleAuthError } from '@/lib/middleware/auth.middleware'
import { db, users } from '@/lib/db'
import { eq, and, or } from 'drizzle-orm'
import { hashPassword, verifyPassword } from '@/lib/utils/crypto'
import { kindleEmailSchema } from '@/lib/utils/validation'
import { logger } from '@/lib/utils/logger'
import { z } from 'zod'

export const dynamic = 'force-dynamic'

const updateProfileSchema = z.object({
  username: z.string().min(3).max(50).optional(),
  email: z.string().email().optional(),
  currentPassword: z.string().optional(),
  newPassword: z.string().min(6).max(100).optional(),
  kindleEmail: z.union([kindleEmailSchema, z.literal(''), z.null()]).optional(),
  autoSendToKindle: z.boolean().optional(),
})

async function patchHandler(request: NextRequest) {
  try {
    const authResult = await requireAuth(request)
    if (authResult instanceof NextResponse) {
      return authResult
    }

    const { userId } = authResult
    const body = await request.json()

    // Validate input
    const validationResult = updateProfileSchema.safeParse(body)
    if (!validationResult.success) {
      return NextResponse.json(
        { error: 'Invalid input', details: validationResult.error },
        { status: 400 }
      )
    }

    const {
      username,
      email,
      currentPassword,
      newPassword,
      kindleEmail,
      autoSendToKindle,
    } = validationResult.data

    // Check if username or email is already taken by another user
    if (username !== undefined || email !== undefined) {
      const conflictConditions = []
      if (username !== undefined) {
        conflictConditions.push(eq(users.username, username))
      }
      if (email !== undefined) {
        conflictConditions.push(eq(users.email, email))
      }

      const conflictingUsers = await db
        .select()
        .from(users)
        .where(
          conflictConditions.length === 1
            ? conflictConditions[0]
            : or(...conflictConditions)
        )

      // Filter out current user from conflicts
      const conflicts = conflictingUsers.filter(u => u.id !== userId)

      if (conflicts.length > 0) {
        const conflict = conflicts[0]
        if (username !== undefined && conflict.username === username) {
          return NextResponse.json(
            { error: 'Username is already taken' },
            { status: 409 }
          )
        }
        if (email !== undefined && conflict.email === email) {
          return NextResponse.json(
            { error: 'Email is already taken' },
            { status: 409 }
          )
        }
      }
    }

    // Get current user for password verification
    const [currentUser] = await db
      .select()
      .from(users)
      .where(eq(users.id, userId))

    if (!currentUser) {
      return NextResponse.json(
        { error: 'User not found' },
        { status: 404 }
      )
    }

    // If changing password, verify current password
    let passwordHash = currentUser.passwordHash
    if (newPassword) {
      if (!currentPassword) {
        return NextResponse.json(
          { error: 'Current password is required to set a new password' },
          { status: 400 }
        )
      }

      const isValidPassword = await verifyPassword(currentPassword, currentUser.passwordHash)
      if (!isValidPassword) {
        return NextResponse.json(
          { error: 'Current password is incorrect' },
          { status: 401 }
        )
      }

      passwordHash = await hashPassword(newPassword)
    }

    const nextUsername = username ?? currentUser.username
    const nextEmail = email ?? currentUser.email
    const nextKindleEmail =
      kindleEmail !== undefined
        ? kindleEmail === '' || kindleEmail === null
          ? null
          : kindleEmail
        : (currentUser.kindleEmail ?? null)
    const nextAutoSendToKindle =
      nextKindleEmail === null
        ? false
        : autoSendToKindle !== undefined
          ? autoSendToKindle
          : Boolean(currentUser.autoSendToKindle)

    // Update user
    await db
      .update(users)
      .set({
        username: nextUsername,
        email: nextEmail,
        passwordHash,
        kindleEmail: nextKindleEmail,
        autoSendToKindle: nextAutoSendToKindle,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId))

    logger.info('User profile updated', { userId, username: nextUsername })

    return NextResponse.json({
      message: 'Profile updated successfully',
      kindleEmail: nextKindleEmail,
      autoSendToKindle: nextAutoSendToKindle,
    })
  } catch (error) {
    if (error instanceof AuthError) {
      return handleAuthError(error)
    }

    logger.error('Failed to update profile', { error: error instanceof Error ? error.message : error })
    return NextResponse.json(
      { error: 'Failed to update profile' },
      { status: 500 }
    )
  }
}

export const PATCH = withLogging(patchHandler)
