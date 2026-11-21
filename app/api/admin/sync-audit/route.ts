import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { BookshelfService } from '@/lib/services/bookshelf.service';
import {
  getInstanceConfig,
  INSTANCE_SETTINGS_MAP,
  parseBookshelfInstance,
} from '@/lib/services/bookshelf/instance-config';
import { logger } from '@/lib/utils/logger';
import { withLogging } from '@/lib/middleware/logging.middleware';
import { requireAdmin, AuthError } from '@/lib/middleware/auth.middleware';

export const GET = withLogging(async function GET(request: NextRequest) {
  try {
    // 1. Authorization Check
    try {
      await requireAdmin(request)
    } catch (e) {
      if (e instanceof AuthError) {
        logger.warn('Unauthorized access attempt to sync-audit route')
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
      return NextResponse.json({ error: `${meta.label} configuration missing from database. Cannot perform sync audit.` }, { status: 500 });
    }

    // 2. Fetch the entire Readarr library
    const library = await BookshelfService.getLibraryBooks({ url: cfg.url, apiKey: cfg.apiKey });

    if (!library || !Array.isArray(library)) {
      return NextResponse.json(
        { error: 'Failed to fetch Readarr library payload' },
        { status: 500 }
      );
    }

    const totalReadarrBooksFetched = library.length;

    // Create in-memory Sets for fast lookup
    const readarrIds = new Set<number>();

    for (const book of library) {
      if (book.id) readarrIds.add(Number(book.id));
    }

    // 3. Query Mimirr's Database
    // Fetch requests in stateful tracking states for this instance
    const activeRequests = await db.query.requests.findMany({
      where: (requestsTable, { and, eq, inArray, isNotNull }) =>
        and(
          eq(requestsTable.instance, instance),
          inArray(requestsTable.status, ['approved', 'processing', 'available']),
          isNotNull(requestsTable.bookshelfId)
        ),
    });

    const totalMimirrRecordsChecked = activeRequests.length;
    interface OrphanedAuditRecord {
      sourceTable: 'requests';
      mimirrId: number;
      bookshelfId: number;
      foreignBookId: string | null;
      status: string;
      issue: string;
    }
    const orphanedRecords: OrphanedAuditRecord[] = [];

    // 4. Diffing Logic
    // Check requests table
    for (const req of activeRequests) {
      if (req.bookshelfId !== null && !readarrIds.has(Number(req.bookshelfId))) {
        orphanedRecords.push({
          sourceTable: 'requests',
          mimirrId: req.id,
          bookshelfId: req.bookshelfId,
          foreignBookId: req.foreignBookId,
          status: req.status,
          issue: 'bookshelfId not found in active Readarr library',
        });
      }
    }

    // 5. Build and return Report Structure
    const report = {
      instance,
      auditTimestamp: new Date().toISOString(),
      metrics: {
        totalReadarrBooksFetched,
        totalMimirrRecordsChecked,
        totalOrphaned: orphanedRecords.length,
      },
      orphanedRecords,
    };

    return NextResponse.json(report);

  } catch (error) {
    logger.error('Error in sync-audit route', { error: error instanceof Error ? error.message : error });
    return NextResponse.json(
      { error: 'Internal Server Error' },
      { status: 500 }
    );
  }
});
