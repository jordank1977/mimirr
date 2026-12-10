import { NextRequest, NextResponse } from 'next/server'
import { withLogging } from '@/lib/middleware/logging.middleware'
import { requireAdmin, handleAuthError } from '@/lib/middleware/auth.middleware'
import { RequestApprovalError, RequestService } from '@/lib/services/request.service'
import { logger } from '@/lib/utils/logger'

export const dynamic = 'force-dynamic'

/**
 * POST /api/requests/[id]/approve - Approve a request (admin only)
 */
async function postHandler(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAdmin(request)
    const { id } = await params
    const requestId = parseInt(id)

    if (isNaN(requestId)) {
      return NextResponse.json({ error: 'Invalid request ID' }, { status: 400 })
    }

    const updatedRequest = await RequestService.approveRequest(
      requestId,
      user.userId,
      { autoApproved: false }
    )

    return NextResponse.json({ request: updatedRequest })
  } catch (error) {
    if (error instanceof RequestApprovalError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode })
    }

    if (error instanceof Error && error.message.includes('Authentication')) {
      return handleAuthError(error)
    }

    logger.error('Approve request API error', {
      error: error instanceof Error ? error.message : error,
    })
    return NextResponse.json(
      { error: 'Failed to approve request' },
      { status: 500 }
    )
  }
}

export const POST = withLogging(postHandler)
