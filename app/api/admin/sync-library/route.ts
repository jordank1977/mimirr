import { NextRequest, NextResponse } from 'next/server';
import { SyncService } from '@/lib/services/sync.service';
import {
  getInstanceConfig,
  INSTANCE_SETTINGS_MAP,
  parseBookshelfInstance,
} from '@/lib/services/bookshelf/instance-config';
import { logger } from '@/lib/utils/logger';
import { withLogging } from '@/lib/middleware/logging.middleware';
import { requireAdmin, AuthError } from '@/lib/middleware/auth.middleware';

export const dynamic = 'force-dynamic';
// Increase Vercel function timeout if deployed on Vercel, though this is primarily for self-hosted Docker
export const maxDuration = 300;

export const POST = withLogging(async function POST(request: NextRequest) {
  try {
    // 1. Authorization Check
    try {
      await requireAdmin(request)
    } catch (e) {
      if (e instanceof AuthError) {
        logger.warn('Unauthorized access attempt to sync-library route')
        return new NextResponse('Unauthorized', { status: 401 })
      }
      throw e
    }

    const instance = parseBookshelfInstance(
      request.nextUrl.searchParams.get('instance')
    );
    const meta = INSTANCE_SETTINGS_MAP[instance];

    // Fetch configuration for BookshelfService
    const cfg = await getInstanceConfig(instance);

    if (!cfg.configured) {
      return NextResponse.json(
        { error: `${meta.label} configuration missing. Cannot perform Baseline Sync.` },
        { status: 500 }
      );
    }

    logger.debug('Triggering manual Baseline Sync', { instance });

    const bookshelfConfig = {
      url: cfg.url,
      apiKey: cfg.apiKey,
    };

    // Execute the detached heavy sync
    const report = await SyncService.reconcileWithReadarr(bookshelfConfig, undefined, instance);

    return NextResponse.json({
      success: true,
      instance,
      message: `Baseline Sync (${meta.shortLabel}) and Historical Reconciliation completed successfully. Added ${report.added} ghosts, removed ${report.orphaned} orphans, purged ${report.purged} metadata caches.`
    });

  } catch (error) {
    logger.error('Error executing Baseline Sync route', { error: error instanceof Error ? error.message : error });
    return NextResponse.json(
      { error: 'Internal Server Error during Baseline Sync' },
      { status: 500 }
    );
  }
});
