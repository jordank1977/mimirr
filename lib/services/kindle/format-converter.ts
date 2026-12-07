import { execFile } from 'child_process'
import fs from 'fs'
import path from 'path'
import { promisify } from 'util'
import { nanoid } from 'nanoid'
import {
  extractZipEntriesSafely,
  KindlePipelineError,
  MAX_RAW_EBOOK_BYTES,
  MAX_UNCOMPRESSED_ZIP_BYTES,
  normalizeArchivePath,
  runEpubPreflight,
  type KindlePipelineErrorCode,
} from './epub-preflight'
import {
  compressEpubToTargetSize,
  DEFAULT_MAX_KINDLE_ATTACHMENT_BYTES,
} from './image-compressor'
import type { SupportedEbookExtension } from './kindle-config'

export { KindlePipelineError, type KindlePipelineErrorCode }

const execFileAsync = promisify(execFile)

export interface PreparedKindleArtifact {
  outputFilePath: string
  finalExtension: '.epub' | '.pdf'
  mimeType: 'application/epub+zip' | 'application/pdf'
  sizeBytes: number
  repairsApplied: string[]
}

export interface PrepareKindleDeliverableParams {
  localPath: string
  extension: SupportedEbookExtension
  expectedSize?: number
  tempWorkDir: string
  bookTitle: string
  bookAuthor: string
  maxBytes?: number
  forceRefreshIdentifier?: boolean
  fallbackCoverBuffer?: Buffer | null
  fetchFallbackCover?: () => Promise<Buffer | null>
}

function getErrnoCode(err: unknown): string | undefined {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = (err as { code?: unknown }).code
    return typeof code === 'string' ? code : undefined
  }
  return undefined
}

function stripKoboSpans(xhtml: string): { updated: string; changed: boolean } {
  const koboSpanRegex =
    /<span\b[^>]*\bclass\s*=\s*(?:"[^"]*\bkoboSpan\b[^"]*"|'[^']*\bkoboSpan\b[^']*')[^>]*>([\s\S]*?)<\/span>/gi
  let current = xhtml
  let changed = false
  for (let pass = 0; pass < 10; pass += 1) {
    const next = current.replace(koboSpanRegex, (_full, inner: string) => {
      changed = true
      return inner
    })
    if (next === current) break
    current = next
  }
  return { updated: current, changed }
}

async function verifyPdfMagicBytes(localPath: string): Promise<void> {
  const handle = await fs.promises.open(localPath, 'r')
  try {
    const headerBuf = Buffer.alloc(1024)
    const { bytesRead } = await handle.read(headerBuf, 0, headerBuf.length, 0)
    const slice = headerBuf.subarray(0, bytesRead).toString('latin1')
    if (!slice.includes('%PDF-')) {
      throw new KindlePipelineError({
        code: 'CORRUPT_EBOOK',
        message: `Missing %PDF- header in ${localPath}`,
        userMessage: 'PDF file appears to be corrupt or invalid',
      })
    }
  } finally {
    await handle.close()
  }
}

async function runMobiUnpack(inputPath: string, unpackDir: string): Promise<void> {
  await fs.promises.mkdir(unpackDir, { recursive: true })
  const candidates = [
    process.env.MOBI_UNPACK_BIN,
    '/opt/mobi-venv/bin/mobiunpack',
    'mobiunpack',
  ].filter((val): val is string => Boolean(val && val.trim()))

  let lastError: unknown = null
  for (const bin of candidates) {
    try {
      await execFileAsync(bin, [inputPath, unpackDir], {
        timeout: 30_000,
        windowsHide: true,
        maxBuffer: 2 * 1024 * 1024,
      })
      return
    } catch (err) {
      const errno = getErrnoCode(err)
      if (errno === 'ENOENT') {
        lastError = err
        continue
      }

      const stderr =
        typeof err === 'object' && err !== null && 'stderr' in err
          ? String((err as { stderr?: unknown }).stderr ?? '')
          : ''
      const stdout =
        typeof err === 'object' && err !== null && 'stdout' in err
          ? String((err as { stdout?: unknown }).stdout ?? '')
          : ''
      const combined = `${stderr}\n${stdout}\n${err instanceof Error ? err.message : String(err)}`

      if (/\b(drm|encrypted|tamper|pid|voucher)\b/i.test(combined)) {
        throw new KindlePipelineError({
          code: 'DRM_PROTECTED',
          message: `MOBI/AZW3 DRM detected: ${combined.slice(0, 300)}`,
          userMessage: 'DRM-protected file cannot be converted for Kindle',
        })
      }

      throw new KindlePipelineError({
        code: 'CORRUPT_EBOOK',
        message: `mobiunpack failed for ${inputPath}: ${combined.slice(0, 300)}`,
        userMessage: 'Failed to unpack MOBI/AZW3 eBook file',
      })
    }
  }

  throw new KindlePipelineError({
    code: 'CONVERTER_UNAVAILABLE',
    message: `No mobiunpack binary found (tried: ${candidates.join(', ')}): ${
      lastError instanceof Error ? lastError.message : String(lastError)
    }`,
    userMessage: 'MOBI/AZW3 converter (mobiunpack) is not installed in this runtime',
  })
}

async function collectFilesRecursive(
  rootDir: string,
  currentDir: string = rootDir,
  depth = 0
): Promise<string[]> {
  if (depth > 8) return []
  const dirEntries = await fs.promises.readdir(currentDir, { withFileTypes: true })
  const files: string[] = []
  for (const entry of dirEntries) {
    const fullPath = path.join(currentDir, entry.name)
    if (entry.isDirectory()) {
      const nested = await collectFilesRecursive(rootDir, fullPath, depth + 1)
      files.push(...nested)
    } else if (entry.isFile()) {
      files.push(fullPath)
    }
  }
  return files
}

async function unpackMobiOrAzw3ToEpubInput(
  localPath: string,
  extension: '.azw3' | '.mobi',
  tempWorkDir: string
): Promise<{ input: Buffer | Map<string, Buffer>; repairTag: string }> {
  const unpackDir = path.join(tempWorkDir, `unpack-${nanoid(8)}`)
  await runMobiUnpack(localPath, unpackDir)

  const extractedFiles = await collectFilesRecursive(unpackDir)
  const repairTag = `converted-${extension.slice(1)}-to-epub`

  // Case A: mobi8/*.epub produced by KindleUnpack
  const mobi8Epub =
    extractedFiles.find((f) => {
      const rel = path.relative(unpackDir, f).replace(/\\/g, '/').toLowerCase()
      return rel.startsWith('mobi8/') && rel.endsWith('.epub')
    }) ?? extractedFiles.find((f) => f.toLowerCase().endsWith('.epub'))

  if (mobi8Epub) {
    const epubStat = await fs.promises.stat(mobi8Epub)
    if (epubStat.size > MAX_RAW_EBOOK_BYTES) {
      throw new KindlePipelineError({
        code: 'ARCHIVE_LIMIT_EXCEEDED',
        message: `Unpacked EPUB exceeds ${MAX_RAW_EBOOK_BYTES} bytes`,
        userMessage: 'Converted eBook exceeds the 150 MiB size limit',
      })
    }
    const epubBuffer = await fs.promises.readFile(mobi8Epub)
    return { input: epubBuffer, repairTag }
  }

  // Case B: Legacy Mobi7 folder containing content.opf (or *.opf)
  const opfFile =
    extractedFiles.find((f) => {
      const rel = path.relative(unpackDir, f).replace(/\\/g, '/').toLowerCase()
      return rel === 'mobi7/content.opf'
    }) ?? extractedFiles.find((f) => f.toLowerCase().endsWith('.opf'))

  if (!opfFile) {
    throw new KindlePipelineError({
      code: 'CORRUPT_EBOOK',
      message: `mobiunpack produced neither an .epub nor a .opf for ${localPath}`,
      userMessage: 'Converted MOBI/AZW3 archive is missing an EPUB or OPF payload',
    })
  }

  const mobi7Root = path.dirname(opfFile)
  const mobi7Files = await collectFilesRecursive(mobi7Root)
  const entries = new Map<string, Buffer>()
  let totalBytes = 0

  for (const filePath of mobi7Files) {
    const relPosix = normalizeArchivePath(path.relative(mobi7Root, filePath))
    if (!relPosix) continue
    const data = await fs.promises.readFile(filePath)
    totalBytes += data.length
    if (totalBytes > MAX_UNCOMPRESSED_ZIP_BYTES) {
      throw new KindlePipelineError({
        code: 'ARCHIVE_LIMIT_EXCEEDED',
        message: 'Unpacked Mobi7 files exceed 250 MiB safety limit',
        userMessage: 'Converted eBook exceeds the 250 MiB uncompressed limit',
      })
    }
    entries.set(relPosix, data)
  }

  const opfRelPath = normalizeArchivePath(path.relative(mobi7Root, opfFile))
  if (!entries.has('META-INF/container.xml')) {
    const containerXml = `<?xml version="1.0" encoding="utf-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="${opfRelPath}" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`
    entries.set('META-INF/container.xml', Buffer.from(containerXml, 'utf8'))
  }

  return { input: entries, repairTag }
}

export async function prepareKindleDeliverable(
  params: PrepareKindleDeliverableParams
): Promise<PreparedKindleArtifact> {
  const maxBytes = params.maxBytes ?? DEFAULT_MAX_KINDLE_ATTACHMENT_BYTES

  // 1. File stability & size pre-check
  let stat: fs.Stats
  try {
    stat = await fs.promises.stat(params.localPath)
  } catch (err) {
    const errno = getErrnoCode(err)
    if (errno === 'ENOENT' || errno === 'EBUSY' || errno === 'EAGAIN') {
      throw new KindlePipelineError({
        code: 'FILE_INCOMPLETE_OR_LOCKED',
        retryable: true,
        message: `Book file unavailable (${errno}): ${params.localPath}`,
        userMessage: 'Book file is still being imported or renamed by Bookshelf',
      })
    }
    throw new KindlePipelineError({
      code: 'CORRUPT_EBOOK',
      retryable: false,
      message: `Cannot stat book file ${params.localPath}: ${
        err instanceof Error ? err.message : String(err)
      }`,
      userMessage: 'Book file could not be read from the library mount',
    })
  }

  if (!stat.isFile() || stat.size <= 0) {
    throw new KindlePipelineError({
      code: 'FILE_INCOMPLETE_OR_LOCKED',
      retryable: true,
      message: `Book file is empty or not a regular file: ${params.localPath}`,
      userMessage: 'Book file is incomplete or still being written',
    })
  }

  if (
    typeof params.expectedSize === 'number' &&
    params.expectedSize > 0 &&
    stat.size !== params.expectedSize
  ) {
    throw new KindlePipelineError({
      code: 'FILE_INCOMPLETE_OR_LOCKED',
      retryable: true,
      message: `Book file size mismatch (disk=${stat.size}, bookshelf=${params.expectedSize})`,
      userMessage: 'Book file is still being imported or renamed by Bookshelf',
    })
  }

  if (stat.size > MAX_RAW_EBOOK_BYTES) {
    throw new KindlePipelineError({
      code: 'ARCHIVE_LIMIT_EXCEEDED',
      retryable: false,
      message: `Raw book file size ${stat.size} exceeds ${MAX_RAW_EBOOK_BYTES} bytes`,
      userMessage: 'Book file exceeds the 150 MiB raw input limit',
    })
  }

  // 2. Native PDF pass-through
  if (params.extension === '.pdf') {
    await verifyPdfMagicBytes(params.localPath)
    if (stat.size > maxBytes) {
      const limitMiB = (maxBytes / (1024 * 1024)).toFixed(1)
      const actualMiB = (stat.size / (1024 * 1024)).toFixed(1)
      throw new KindlePipelineError({
        code: 'FILE_TOO_LARGE_AFTER_COMPRESSION',
        retryable: false,
        message: `PDF size ${stat.size} exceeds limit ${maxBytes}`,
        userMessage: `PDF exceeds ${limitMiB} MiB email limit (${actualMiB} MiB)`,
      })
    }
    const outputFilePath = path.join(params.tempWorkDir, `artifact-${nanoid(10)}.pdf`)
    await fs.promises.copyFile(params.localPath, outputFilePath)
    return {
      outputFilePath,
      finalExtension: '.pdf',
      mimeType: 'application/pdf',
      sizeBytes: stat.size,
      repairsApplied: [],
    }
  }

  // 3. Normalize non-EPUB formats into EPUB input
  let preflightInput: Buffer | Map<string, Buffer>
  const initialRepairs: string[] = []

  if (params.extension === '.kepub') {
    const rawBuffer = await fs.promises.readFile(params.localPath)
    const entries = await extractZipEntriesSafely(rawBuffer)
    for (const [entryPath, buf] of entries.entries()) {
      if (!/\.(xhtml|html|htm)$/i.test(entryPath)) continue
      const { updated, changed } = stripKoboSpans(buf.toString('utf8'))
      if (changed) {
        entries.set(entryPath, Buffer.from(updated, 'utf8'))
      }
    }
    initialRepairs.push('converted-kepub-to-epub')
    preflightInput = entries
  } else if (params.extension === '.azw3' || params.extension === '.mobi') {
    const unpacked = await unpackMobiOrAzw3ToEpubInput(
      params.localPath,
      params.extension,
      params.tempWorkDir
    )
    initialRepairs.push(unpacked.repairTag)
    preflightInput = unpacked.input
  } else {
    preflightInput = await fs.promises.readFile(params.localPath)
  }

  // 4. EPUB Sanitizer, Metadata & Cover Healer
  const preflightResult = await runEpubPreflight(preflightInput, {
    bookTitle: params.bookTitle,
    bookAuthor: params.bookAuthor,
    forceRefreshIdentifier: params.forceRefreshIdentifier,
    fallbackCoverBuffer: params.fallbackCoverBuffer,
    fetchFallbackCover: params.fetchFallbackCover,
    initialRepairs,
  })

  // 5. Adaptive < maxBytes Compression
  let finalBuffer = preflightResult.epubBuffer
  const repairsApplied = [...preflightResult.repairsApplied]

  if (finalBuffer.length > maxBytes) {
    const compressed = await compressEpubToTargetSize({
      entries: preflightResult.entries,
      opfPath: preflightResult.opfPath,
      currentBuffer: finalBuffer,
      maxBytes,
    })
    finalBuffer = compressed.buffer
    for (const r of compressed.repairsApplied) {
      if (!repairsApplied.includes(r)) {
        repairsApplied.push(r)
      }
    }
  }

  const outputFilePath = path.join(params.tempWorkDir, `artifact-${nanoid(10)}.epub`)
  await fs.promises.writeFile(outputFilePath, finalBuffer)

  return {
    outputFilePath,
    finalExtension: '.epub',
    mimeType: 'application/epub+zip',
    sizeBytes: finalBuffer.length,
    repairsApplied,
  }
}
