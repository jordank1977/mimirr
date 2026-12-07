import crypto from 'crypto'
import path from 'path'
import JSZip from 'jszip'
import { XMLBuilder, XMLParser } from 'fast-xml-parser'
import sharp from 'sharp'

export const MAX_RAW_EBOOK_BYTES = 150 * 1024 * 1024 // 150 MiB
export const MAX_UNCOMPRESSED_ZIP_BYTES = 250 * 1024 * 1024 // 250 MiB

export const KINDLE_PIPELINE_ERROR_CODES = [
  'FILE_INCOMPLETE_OR_LOCKED',
  'DRM_PROTECTED',
  'CONVERTER_UNAVAILABLE',
  'ARCHIVE_LIMIT_EXCEEDED',
  'FILE_TOO_LARGE_AFTER_COMPRESSION',
  'CORRUPT_EBOOK',
] as const

export type KindlePipelineErrorCode = (typeof KINDLE_PIPELINE_ERROR_CODES)[number]

export class KindlePipelineError extends Error {
  readonly code: KindlePipelineErrorCode
  readonly retryable: boolean
  readonly userMessage: string

  constructor(params: {
    code: KindlePipelineErrorCode
    message: string
    userMessage?: string
    retryable?: boolean
  }) {
    super(params.message)
    this.name = 'KindlePipelineError'
    this.code = params.code
    this.retryable =
      params.retryable !== undefined
        ? params.retryable
        : params.code === 'FILE_INCOMPLETE_OR_LOCKED'
    this.userMessage = params.userMessage ?? params.message
  }
}

export type XmlAttributes = Record<string, string>
export type OrderedXmlNode = {
  ':@'?: XmlAttributes
  '#text'?: string
} & {
  [tagName: string]: OrderedXmlNode[] | XmlAttributes | string | undefined
}

const ALLOWED_FONT_OBFUSCATION_URIS = new Set([
  'http://www.idpf.org/2008/embedding',
  'http://ns.adobe.com/pdf/enc#rc',
])

const XML_HEADER = '<?xml version="1.0" encoding="utf-8"?>'

export function createXmlParser(ignoreDeclaration = false): XMLParser {
  return new XMLParser({
    preserveOrder: true,
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    processEntities: false,
    parseTagValue: false,
    parseAttributeValue: false,
    trimValues: false,
    ignoreDeclaration,
  })
}

export function createXmlBuilder(format = true): XMLBuilder {
  return new XMLBuilder({
    preserveOrder: true,
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    processEntities: false,
    format,
    indentBy: '  ',
    suppressEmptyNode: true,
    suppressBooleanAttributes: false,
  })
}

const OPF_CONTAINER_LOCAL_NAMES = new Set([
  'package',
  'metadata',
  'manifest',
  'spine',
  'guide',
  'collection',
  'bindings',
])

const STRIPPED_IDENTIFIER_SCHEMES = new Set(['mobi-asin', 'asin', 'amazon'])

function pruneOpfStructuralWhitespace(nodes: OrderedXmlNode[]): OrderedXmlNode[] {
  const result: OrderedXmlNode[] = []
  for (const node of nodes) {
    const tagName = getNodeTagName(node)
    if (tagName === null && typeof node['#text'] === 'string' && /^\s*$/.test(node['#text'])) {
      continue
    }
    if (
      tagName !== null &&
      OPF_CONTAINER_LOCAL_NAMES.has(getNodeLocalName(tagName)) &&
      Array.isArray(node[tagName])
    ) {
      result.push({
        ...node,
        [tagName]: pruneOpfStructuralWhitespace(node[tagName] as OrderedXmlNode[]),
      })
    } else {
      result.push(node)
    }
  }
  return result
}

export function serializeOpfTree(opfTree: OrderedXmlNode[]): string {
  const pruned = pruneOpfStructuralWhitespace(opfTree)
  return `${XML_HEADER}\n${createXmlBuilder(true).build(pruned).trim()}\n`
}

export function escapeXmlText(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

export function getNodeTagName(node: OrderedXmlNode): string | null {
  for (const key of Object.keys(node)) {
    if (key !== ':@' && key !== '#text' && !key.startsWith('?')) {
      return key
    }
  }
  return null
}

export function getNodeLocalName(tagName: string): string {
  const idx = tagName.indexOf(':')
  return idx === -1 ? tagName : tagName.slice(idx + 1)
}

export function getNodeChildren(node: OrderedXmlNode, tagName?: string): OrderedXmlNode[] {
  const key = tagName ?? getNodeTagName(node)
  if (!key) return []
  const val = node[key]
  return Array.isArray(val) ? val : []
}

export function getNodeAttrs(node: OrderedXmlNode): XmlAttributes {
  if (!node[':@']) {
    node[':@'] = {}
  }
  return node[':@']
}

export function getAttrValue(node: OrderedXmlNode, attrName: string): string | undefined {
  const attrs = node[':@']
  if (!attrs) return undefined
  return attrs[`@_${attrName}`]
}

export function setAttrValue(node: OrderedXmlNode, attrName: string, value: string): void {
  const attrs = getNodeAttrs(node)
  attrs[`@_${attrName}`] = value
}

export function getTextContent(children: OrderedXmlNode[]): string {
  let result = ''
  for (const child of children) {
    if (typeof child['#text'] === 'string') {
      result += child['#text']
    }
  }
  return result
}

export function setTextContent(node: OrderedXmlNode, tagName: string, textValue: string): void {
  node[tagName] = [{ '#text': escapeXmlText(textValue) }]
}

export function findFirstElementByLocalName(
  nodes: OrderedXmlNode[],
  localName: string
): OrderedXmlNode | null {
  for (const node of nodes) {
    const tag = getNodeTagName(node)
    if (tag && getNodeLocalName(tag) === localName) {
      return node
    }
  }
  return null
}

export function findElementsRecursive(
  nodes: OrderedXmlNode[],
  localName: string,
  results: OrderedXmlNode[] = []
): OrderedXmlNode[] {
  for (const node of nodes) {
    const tag = getNodeTagName(node)
    if (!tag) continue
    if (getNodeLocalName(tag) === localName) {
      results.push(node)
    }
    const children = getNodeChildren(node, tag)
    if (children.length > 0) {
      findElementsRecursive(children, localName, results)
    }
  }
  return results
}

export function normalizeArchivePath(rawPath: string): string {
  const posix = rawPath.replace(/\\/g, '/').replace(/^\/+/, '')
  const segments = posix.split('/')
  const clean: string[] = []
  for (const seg of segments) {
    if (!seg || seg === '.') continue
    if (seg === '..') {
      throw new KindlePipelineError({
        code: 'CORRUPT_EBOOK',
        message: `Unsafe archive path traversal detected: ${rawPath}`,
        userMessage: 'eBook archive contains an unsafe file path',
      })
    }
    clean.push(seg)
  }
  return clean.join('/')
}

export function resolveArchiveRelativePath(baseDir: string, relativeHref: string): string | null {
  const withoutFragment = relativeHref.split('#')[0].split('?')[0].trim()
  if (
    !withoutFragment ||
    /^(data:|https?:|mailto:|tel:|javascript:)/i.test(withoutFragment)
  ) {
    return null
  }
  let decoded = withoutFragment
  try {
    decoded = decodeURIComponent(withoutFragment)
  } catch {
    decoded = withoutFragment
  }
  const joined = baseDir ? `${baseDir}/${decoded}` : decoded
  const normalized = path.posix.normalize(joined.replace(/\\/g, '/'))
  if (normalized.startsWith('..') || normalized.startsWith('/')) {
    return null
  }
  return normalized
}

export function toRelativeHref(fromDir: string, targetArchivePath: string): string {
  const rel = fromDir
    ? path.posix.relative(fromDir, targetArchivePath)
    : targetArchivePath
  return rel
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/')
}

function precheckCentralDirectorySize(zipBuffer: Buffer): void {
  // Scan backwards for End of Central Directory signature 0x06054b50
  const minOffset = Math.max(0, zipBuffer.length - 65_557)
  let eocdOffset = -1
  for (let i = zipBuffer.length - 22; i >= minOffset; i -= 1) {
    if (zipBuffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i
      break
    }
  }

  if (eocdOffset === -1) {
    return
  }

  const cdSize = zipBuffer.readUInt32LE(eocdOffset + 12)
  const cdOffset = zipBuffer.readUInt32LE(eocdOffset + 16)
  if (cdOffset === 0xffffffff || cdSize === 0xffffffff) {
    throw new KindlePipelineError({
      code: 'ARCHIVE_LIMIT_EXCEEDED',
      message: 'ZIP64 archive exceeds maximum allowed uncompressed size',
      userMessage: 'eBook archive exceeds the 250 MiB uncompressed safety limit',
    })
  }

  const cdEnd = cdOffset + cdSize
  if (cdEnd > zipBuffer.length) {
    return
  }

  let cursor = cdOffset
  let totalUncompressed = 0
  while (cursor + 46 <= cdEnd) {
    if (zipBuffer.readUInt32LE(cursor) !== 0x02014b50) {
      break
    }
    const uncompressedSize = zipBuffer.readUInt32LE(cursor + 24)
    const fileNameLen = zipBuffer.readUInt16LE(cursor + 28)
    const extraFieldLen = zipBuffer.readUInt16LE(cursor + 30)
    const commentLen = zipBuffer.readUInt16LE(cursor + 32)

    if (uncompressedSize === 0xffffffff) {
      throw new KindlePipelineError({
        code: 'ARCHIVE_LIMIT_EXCEEDED',
        message: 'ZIP64 entry exceeds maximum allowed uncompressed size',
        userMessage: 'eBook archive exceeds the 250 MiB uncompressed safety limit',
      })
    }

    totalUncompressed += uncompressedSize
    if (totalUncompressed > MAX_UNCOMPRESSED_ZIP_BYTES) {
      throw new KindlePipelineError({
        code: 'ARCHIVE_LIMIT_EXCEEDED',
        message: `Archive uncompressed size exceeds ${MAX_UNCOMPRESSED_ZIP_BYTES} bytes`,
        userMessage: 'eBook archive exceeds the 250 MiB uncompressed safety limit',
      })
    }

    cursor += 46 + fileNameLen + extraFieldLen + commentLen
  }
}

async function readStreamWithLimit(
  stream: NodeJS.ReadableStream,
  remainingBudget: number
): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = []
    let bytes = 0
    let aborted = false

    stream.on('data', (chunk: Buffer | string) => {
      if (aborted) return
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      bytes += buf.length
      if (bytes > remainingBudget) {
        aborted = true
        reject(
          new KindlePipelineError({
            code: 'ARCHIVE_LIMIT_EXCEEDED',
            message: `Archive extracted bytes exceeded ${MAX_UNCOMPRESSED_ZIP_BYTES} bytes`,
            userMessage: 'eBook archive exceeds the 250 MiB uncompressed safety limit',
          })
        )
        return
      }
      chunks.push(buf)
    })

    stream.on('error', (err: Error) => {
      if (!aborted) {
        reject(err)
      }
    })

    stream.on('end', () => {
      if (!aborted) {
        resolve(Buffer.concat(chunks, bytes))
      }
    })
  })
}

export async function extractZipEntriesSafely(
  input: Buffer | JSZip
): Promise<Map<string, Buffer>> {
  let zip: JSZip
  if (Buffer.isBuffer(input)) {
    if (input.length > MAX_RAW_EBOOK_BYTES) {
      throw new KindlePipelineError({
        code: 'ARCHIVE_LIMIT_EXCEEDED',
        message: `Raw archive size ${input.length} exceeds ${MAX_RAW_EBOOK_BYTES} bytes`,
        userMessage: 'eBook file exceeds the 150 MiB raw input limit',
      })
    }
    precheckCentralDirectorySize(input)
    try {
      zip = await JSZip.loadAsync(input)
    } catch (err) {
      if (err instanceof KindlePipelineError) throw err
      throw new KindlePipelineError({
        code: 'CORRUPT_EBOOK',
        message: `Failed to parse ZIP container: ${err instanceof Error ? err.message : String(err)}`,
        userMessage: 'eBook file is corrupt or not a valid EPUB archive',
      })
    }
  } else {
    zip = input
  }

  const entries = new Map<string, Buffer>()
  let totalExtractedBytes = 0

  for (const [rawName, entry] of Object.entries(zip.files)) {
    if (entry.dir || rawName.endsWith('/')) {
      continue
    }
    const normalizedPath = normalizeArchivePath(rawName)
    if (!normalizedPath) continue

    const remainingBudget = MAX_UNCOMPRESSED_ZIP_BYTES - totalExtractedBytes
    let data: Buffer
    try {
      data = await readStreamWithLimit(entry.nodeStream('nodebuffer'), remainingBudget)
    } catch (err) {
      if (err instanceof KindlePipelineError) throw err
      throw new KindlePipelineError({
        code: 'CORRUPT_EBOOK',
        message: `Failed to extract archive entry ${normalizedPath}: ${err instanceof Error ? err.message : String(err)}`,
        userMessage: 'eBook file contains corrupt compressed data',
      })
    }

    totalExtractedBytes += data.length
    entries.set(normalizedPath, data)
  }

  return entries
}

function findEntryCaseInsensitive(
  entries: Map<string, Buffer>,
  targetPath: string
): { key: string; buffer: Buffer } | null {
  const exact = entries.get(targetPath)
  if (exact) {
    return { key: targetPath, buffer: exact }
  }
  const lower = targetPath.toLowerCase()
  for (const [k, buf] of entries.entries()) {
    if (k.toLowerCase() === lower) {
      return { key: k, buffer: buf }
    }
  }
  return null
}

function assertNoDrmProtection(entries: Map<string, Buffer>): void {
  const encryptionEntry = findEntryCaseInsensitive(entries, 'META-INF/encryption.xml')
  if (!encryptionEntry) {
    return
  }

  const xmlText = encryptionEntry.buffer.toString('utf8')
  let parsed: OrderedXmlNode[]
  try {
    parsed = createXmlParser(false).parse(xmlText) as OrderedXmlNode[]
  } catch {
    throw new KindlePipelineError({
      code: 'DRM_PROTECTED',
      message: 'Unreadable META-INF/encryption.xml detected',
      userMessage: 'DRM-protected file cannot be converted for Kindle',
    })
  }

  const encryptionMethods = findElementsRecursive(parsed, 'EncryptionMethod')
  const encryptedDataNodes = findElementsRecursive(parsed, 'EncryptedData')

  if (encryptedDataNodes.length > 0 && encryptionMethods.length === 0) {
    throw new KindlePipelineError({
      code: 'DRM_PROTECTED',
      message: 'EncryptedData present without font obfuscation EncryptionMethod',
      userMessage: 'DRM-protected file cannot be converted for Kindle',
    })
  }

  for (const methodNode of encryptionMethods) {
    const algorithm = (getAttrValue(methodNode, 'Algorithm') ?? '').trim().toLowerCase()
    if (!ALLOWED_FONT_OBFUSCATION_URIS.has(algorithm)) {
      throw new KindlePipelineError({
        code: 'DRM_PROTECTED',
        message: `Unsupported encryption algorithm in META-INF/encryption.xml: ${algorithm || 'unknown'}`,
        userMessage: 'DRM-protected file cannot be converted for Kindle',
      })
    }
  }
}

function resolveOpfPath(entries: Map<string, Buffer>): string {
  const containerEntry = findEntryCaseInsensitive(entries, 'META-INF/container.xml')
  if (!containerEntry) {
    throw new KindlePipelineError({
      code: 'CORRUPT_EBOOK',
      message: 'Missing META-INF/container.xml in EPUB archive',
      userMessage: 'eBook archive is missing META-INF/container.xml',
    })
  }

  let parsed: OrderedXmlNode[]
  try {
    parsed = createXmlParser(false).parse(containerEntry.buffer.toString('utf8')) as OrderedXmlNode[]
  } catch {
    throw new KindlePipelineError({
      code: 'CORRUPT_EBOOK',
      message: 'Malformed META-INF/container.xml',
      userMessage: 'eBook archive has a malformed container.xml',
    })
  }

  const rootfiles = findElementsRecursive(parsed, 'rootfile')
  if (rootfiles.length === 0) {
    throw new KindlePipelineError({
      code: 'CORRUPT_EBOOK',
      message: 'No <rootfile> found in META-INF/container.xml',
      userMessage: 'eBook archive does not declare a package OPF file',
    })
  }

  const primaryRootfile =
    rootfiles.find(
      (node) => getAttrValue(node, 'media-type') === 'application/oebps-package+xml'
    ) ?? rootfiles[0]

  const fullPath = getAttrValue(primaryRootfile, 'full-path')
  if (!fullPath) {
    throw new KindlePipelineError({
      code: 'CORRUPT_EBOOK',
      message: 'Missing full-path attribute on container.xml <rootfile>',
      userMessage: 'eBook archive has an invalid container.xml rootfile',
    })
  }

  const normalizedOpfPath = normalizeArchivePath(fullPath)
  const matched = findEntryCaseInsensitive(entries, normalizedOpfPath)
  if (!matched) {
    throw new KindlePipelineError({
      code: 'CORRUPT_EBOOK',
      message: `OPF file not found in archive: ${normalizedOpfPath}`,
      userMessage: 'eBook package OPF file is missing from the archive',
    })
  }

  return matched.key
}

function normalizeLanguageCode(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return 'en'
  const lower = trimmed.toLowerCase()
  if (lower === 'und' || lower === 'english' || lower === 'eng') {
    return 'en'
  }
  const hyphenated = trimmed.replace(/_/g, '-')
  if (/^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*$/.test(hyphenated)) {
    return hyphenated
  }
  return 'en'
}

function stripBomAndControlChars(text: string): { cleaned: string; changed: boolean } {
  let changed = false
  let result = text
  if (result.charCodeAt(0) === 0xfeff) {
    result = result.slice(1)
    changed = true
  }
  const stripped = result.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
  if (stripped !== result) {
    result = stripped
    changed = true
  }
  return { cleaned: result, changed }
}

function ensureUtf8XmlDeclaration(text: string): { updated: string; changed: boolean } {
  const trimmedStart = text.trimStart()
  if (/^<\?xml\b/i.test(trimmedStart)) {
    const replaced = trimmedStart.replace(
      /^<\?xml\b[^?]*\?>/i,
      XML_HEADER
    )
    return { updated: replaced, changed: replaced !== text }
  }
  return { updated: `${XML_HEADER}\n${trimmedStart}`, changed: true }
}

function replaceUndeclaredNbsp(text: string): { updated: string; changed: boolean } {
  if (!text.includes('&nbsp;')) {
    return { updated: text, changed: false }
  }
  const hasEntityDecl = /<!DOCTYPE\b[\s\S]*?<!ENTITY\s+nbsp\b/i.test(text)
  if (hasEntityDecl) {
    return { updated: text, changed: false }
  }
  return { updated: text.replace(/&nbsp;/g, '&#160;'), changed: true }
}

function sanitizeOrphanedImages(
  xhtml: string,
  docDir: string,
  archivePathsLower: Set<string>
): { updated: string; removedCount: number } {
  let removedCount = 0
  const updated = xhtml.replace(/<img\b([^>]*?)(?:\/?>)/gi, (fullMatch, attrs: string) => {
    const srcMatch = attrs.match(/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')/i)
    if (!srcMatch) {
      removedCount += 1
      return ''
    }
    const rawSrc = (srcMatch[1] ?? srcMatch[2] ?? '').trim()
    if (!rawSrc) {
      removedCount += 1
      return ''
    }
    if (/^(data:|https?:)/i.test(rawSrc)) {
      return fullMatch
    }
    const resolved = resolveArchiveRelativePath(docDir, rawSrc)
    if (!resolved || !archivePathsLower.has(resolved.toLowerCase())) {
      removedCount += 1
      return ''
    }
    return fullMatch
  })

  return { updated, removedCount }
}

function sanitizeCssForDarkMode(css: string): { updated: string; changed: boolean } {
  const { cleaned, changed: baseChanged } = stripBomAndControlChars(css)
  let changed = baseChanged

  const updated = cleaned.replace(
    /(^|[\s,}])((?:body|p)(?:\s*,\s*(?:body|p))*)\s*\{([^}]*)\}/gi,
    (fullMatch, prefix: string, selector: string, bodyContent: string) => {
      let nextBody = bodyContent.replace(
        /(?:^|;)\s*color\s*:\s*(?:#000000|#000|black|rgb\(\s*0\s*,\s*0\s*,\s*0\s*\))\s*(?:!important)?\s*(?=;|$)/gi,
        (propMatch) => {
          changed = true
          return propMatch.trimStart().startsWith(';') ? ';' : ''
        }
      )

      nextBody = nextBody.replace(
        /(?:^|;)\s*line-height\s*:\s*([0-9]*\.?[0-9]+)(em|rem|%)?\s*(?:!important)?\s*(?=;|$)/gi,
        (propMatch, numStr: string, unit: string | undefined) => {
          const val = Number.parseFloat(numStr)
          if (!Number.isFinite(val)) return propMatch
          const normalized = unit === '%' ? val / 100 : val
          if (normalized < 1.2) {
            changed = true
            return propMatch.trimStart().startsWith(';') ? ';' : ''
          }
          return propMatch
        }
      )

      return `${prefix}${selector} {${nextBody}}`
    }
  )

  return { updated, changed }
}

function replaceTextReferencesAcrossDocs(
  entries: Map<string, Buffer>,
  oldArchivePath: string,
  newArchivePath: string
): void {
  const oldBasename = path.posix.basename(oldArchivePath)
  const newBasename = path.posix.basename(newArchivePath)
  if (!oldBasename || oldBasename === newBasename) return

  const escapedOld = oldBasename.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const refRegex = new RegExp(`(["'(])${escapedOld}(["')])`, 'g')
  const pathSuffixRegex = new RegExp(`(/)${escapedOld}(["')])`, 'g')

  for (const [entryPath, buf] of entries.entries()) {
    if (!/\.(xhtml|html|htm|svg|css|ncx)$/i.test(entryPath)) continue
    const text = buf.toString('utf8')
    if (!text.includes(oldBasename)) continue
    const updated = text
      .replace(refRegex, `$1${newBasename}$2`)
      .replace(pathSuffixRegex, `$1${newBasename}$2`)
    if (updated !== text) {
      entries.set(entryPath, Buffer.from(updated, 'utf8'))
    }
  }
}

export async function buildCompliantEpubBuffer(
  entries: Map<string, Buffer>
): Promise<Buffer> {
  const outZip = new JSZip()
  outZip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })

  const containerEntry = findEntryCaseInsensitive(entries, 'META-INF/container.xml')
  if (containerEntry) {
    outZip.file('META-INF/container.xml', containerEntry.buffer, {
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    })
  }

  const remainingKeys = Array.from(entries.keys())
    .filter((key) => {
      const lower = key.toLowerCase()
      return (
        lower !== 'mimetype' &&
        lower !== 'meta-inf/container.xml' &&
        !key.endsWith('/')
      )
    })
    .sort()

  for (const entryPath of remainingKeys) {
    const data = entries.get(entryPath)
    if (!data) continue
    outZip.file(entryPath, data, {
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    })
  }

  return outZip.generateAsync({ type: 'nodebuffer', platform: 'DOS' })
}

export interface EpubPreflightOptions {
  bookTitle: string
  bookAuthor: string
  forceRefreshIdentifier?: boolean
  fallbackCoverBuffer?: Buffer | null
  fetchFallbackCover?: () => Promise<Buffer | null>
  initialRepairs?: string[]
}

export interface EpubPreflightResult {
  epubBuffer: Buffer
  entries: Map<string, Buffer>
  opfPath: string
  repairsApplied: string[]
}

export async function runEpubPreflight(
  input: Buffer | Map<string, Buffer>,
  options: EpubPreflightOptions
): Promise<EpubPreflightResult> {
  const repairs = new Set<string>(options.initialRepairs ?? [])
  const entries = Buffer.isBuffer(input)
    ? await extractZipEntriesSafely(input)
    : new Map(input)

  assertNoDrmProtection(entries)
  const opfPath = resolveOpfPath(entries)
  const opfDir = path.posix.dirname(opfPath) === '.' ? '' : path.posix.dirname(opfPath)

  const opfBuffer = entries.get(opfPath)
  if (!opfBuffer) {
    throw new KindlePipelineError({
      code: 'CORRUPT_EBOOK',
      message: `Missing OPF file: ${opfPath}`,
      userMessage: 'eBook package OPF file is missing',
    })
  }

  const { cleaned: opfRawXml } = stripBomAndControlChars(opfBuffer.toString('utf8'))
  let opfTree: OrderedXmlNode[]
  try {
    opfTree = createXmlParser(true).parse(opfRawXml) as OrderedXmlNode[]
  } catch (err) {
    throw new KindlePipelineError({
      code: 'CORRUPT_EBOOK',
      message: `Failed to parse OPF XML: ${err instanceof Error ? err.message : String(err)}`,
      userMessage: 'eBook package OPF XML is malformed',
    })
  }

  const packageNode = findFirstElementByLocalName(opfTree, 'package')
  if (!packageNode) {
    throw new KindlePipelineError({
      code: 'CORRUPT_EBOOK',
      message: 'Missing <package> root element in OPF',
      userMessage: 'eBook package OPF is missing its root <package> element',
    })
  }

  const packageTag = getNodeTagName(packageNode) ?? 'package'
  const packageChildren = getNodeChildren(packageNode, packageTag)

  let metadataNode = findFirstElementByLocalName(packageChildren, 'metadata')
  if (!metadataNode) {
    metadataNode = { metadata: [] }
    packageChildren.unshift(metadataNode)
  }
  const metadataTag = getNodeTagName(metadataNode) ?? 'metadata'
  const metadataChildren = getNodeChildren(metadataNode, metadataTag)

  const hasDcNs =
    Boolean(getAttrValue(packageNode, 'xmlns:dc')) ||
    Boolean(getAttrValue(metadataNode, 'xmlns:dc'))
  if (!hasDcNs) {
    setAttrValue(packageNode, 'xmlns:dc', 'http://purl.org/dc/elements/1.1/')
  }

  let manifestNode = findFirstElementByLocalName(packageChildren, 'manifest')
  if (!manifestNode) {
    manifestNode = { manifest: [] }
    packageChildren.push(manifestNode)
  }
  const manifestTag = getNodeTagName(manifestNode) ?? 'manifest'
  const manifestChildren = getNodeChildren(manifestNode, manifestTag)

  // 1. Canonical Title & Author
  const upsertSingleMetadataTag = (localName: string, defaultTag: string, value: string) => {
    const matches: number[] = []
    metadataChildren.forEach((child, index) => {
      const t = getNodeTagName(child)
      if (t && getNodeLocalName(t) === localName) {
        matches.push(index)
      }
    })

    if (matches.length === 0) {
      const created: OrderedXmlNode = { [defaultTag]: [{ '#text': escapeXmlText(value) }] }
      metadataChildren.push(created)
      repairs.add('normalized-metadata')
      return
    }

    const firstNode = metadataChildren[matches[0]]
    const firstTag = getNodeTagName(firstNode) ?? defaultTag
    const currentText = getTextContent(getNodeChildren(firstNode, firstTag)).trim()
    if (currentText !== value.trim() || matches.length > 1) {
      setTextContent(firstNode, firstTag, value.trim())
      repairs.add('normalized-metadata')
    }
    for (let i = matches.length - 1; i >= 1; i -= 1) {
      metadataChildren.splice(matches[i], 1)
    }
  }

  if (options.bookTitle.trim()) {
    upsertSingleMetadataTag('title', 'dc:title', options.bookTitle.trim())
  }
  if (options.bookAuthor.trim()) {
    upsertSingleMetadataTag('creator', 'dc:creator', options.bookAuthor.trim())
  }

  // 2. Language validation
  const languageNode = findFirstElementByLocalName(metadataChildren, 'language')
  if (!languageNode) {
    metadataChildren.push({ 'dc:language': [{ '#text': 'en' }] })
    repairs.add('normalized-language')
  } else {
    const langTag = getNodeTagName(languageNode) ?? 'dc:language'
    const currentLang = getTextContent(getNodeChildren(languageNode, langTag))
    const normalizedLang = normalizeLanguageCode(currentLang)
    if (normalizedLang !== currentLang.trim()) {
      setTextContent(languageNode, langTag, normalizedLang)
      repairs.add('normalized-language')
    }
  }

  // 3. Cover Guarantee & Version-Aware EPUB 2 vs. EPUB 3 Declarations
  const packageVersion = (getAttrValue(packageNode, 'version') ?? '2.0').trim()
  const isEpub3 = packageVersion.startsWith('3')
  sharp.cache(false)
  const manifestItems = manifestChildren.filter((n) => {
    const t = getNodeTagName(n)
    return t !== null && getNodeLocalName(t) === 'item'
  })

  const metaCoverNode = metadataChildren.find((n) => {
    const t = getNodeTagName(n)
    return (
      t !== null &&
      getNodeLocalName(t) === 'meta' &&
      getAttrValue(n, 'name') === 'cover'
    )
  })
  const metaCoverId = metaCoverNode ? getAttrValue(metaCoverNode, 'content') : undefined

  let coverItem = manifestItems.find((item) => {
    const props = (getAttrValue(item, 'properties') ?? '').split(/\s+/)
    return props.includes('cover-image')
  })
  if (!coverItem && metaCoverId) {
    coverItem = manifestItems.find((item) => getAttrValue(item, 'id') === metaCoverId)
  }

  let coverArchivePath: string | null = null
  if (coverItem) {
    const rawHref = getAttrValue(coverItem, 'href') ?? ''
    const resolved = resolveArchiveRelativePath(opfDir, rawHref)
    if (resolved) {
      const matchedCover = findEntryCaseInsensitive(entries, resolved)
      if (matchedCover) {
        coverArchivePath = matchedCover.key
      }
    }
  }

  let injectedNewCover = false
  if (coverItem && coverArchivePath) {
    const mediaType = (getAttrValue(coverItem, 'media-type') ?? '').toLowerCase()
    const isWebp =
      mediaType === 'image/webp' || coverArchivePath.toLowerCase().endsWith('.webp')

    if (isWebp) {
      const webpBuffer = entries.get(coverArchivePath)
      if (webpBuffer) {
        try {
          const jpgBuffer = await sharp(webpBuffer)
            .jpeg({ quality: 82, mozjpeg: true })
            .toBuffer()
          const newCoverPath = coverArchivePath.replace(/\.webp$/i, '.jpg')
          entries.delete(coverArchivePath)
          entries.set(newCoverPath, jpgBuffer)
          setAttrValue(coverItem, 'href', toRelativeHref(opfDir, newCoverPath))
          setAttrValue(coverItem, 'media-type', 'image/jpeg')
          replaceTextReferencesAcrossDocs(entries, coverArchivePath, newCoverPath)
          coverArchivePath = newCoverPath
          repairs.add('transcoded-webp-cover')
        } catch {
          // Leave original cover intact if sharp fails to decode corrupt WebP
        }
      }
    }
  } else {
    // No valid cover in archive — inject fallback cover if available
    const fallbackBuf =
      options.fallbackCoverBuffer ??
      (options.fetchFallbackCover ? await options.fetchFallbackCover() : null)

    if (fallbackBuf && fallbackBuf.length > 0) {
      try {
        const normalizedJpeg = await sharp(fallbackBuf)
          .resize({
            width: 1264,
            height: 1680,
            fit: 'inside',
            withoutEnlargement: true,
          })
          .jpeg({ quality: 82, mozjpeg: true })
          .toBuffer()

        const targetCoverPath = opfDir
          ? `${opfDir}/mimirr-cover.jpg`
          : 'OEBPS/mimirr-cover.jpg'
        entries.set(targetCoverPath, normalizedJpeg)

        const coverItemId = 'mimirr-cover-image'
        const existingCoverItem = manifestItems.find(
          (item) => getAttrValue(item, 'id') === coverItemId
        )
        const coverHref = toRelativeHref(opfDir, targetCoverPath)

        if (existingCoverItem) {
          setAttrValue(existingCoverItem, 'href', coverHref)
          setAttrValue(existingCoverItem, 'media-type', 'image/jpeg')
          if (isEpub3) {
            setAttrValue(existingCoverItem, 'properties', 'cover-image')
          }
          coverItem = existingCoverItem
        } else {
          const newCoverAttrs: XmlAttributes = {
            '@_id': coverItemId,
            '@_href': coverHref,
            '@_media-type': 'image/jpeg',
          }
          if (isEpub3) {
            newCoverAttrs['@_properties'] = 'cover-image'
          }
          const newCoverItem: OrderedXmlNode = {
            item: [],
            ':@': newCoverAttrs,
          }
          manifestChildren.unshift(newCoverItem)
          coverItem = newCoverItem
        }

        coverArchivePath = targetCoverPath
        injectedNewCover = true
        repairs.add('injected-fallback-cover')
      } catch {
        // Skip cover injection if fallback buffer cannot be decoded
      }
    }
  }

  // Ensure version-compliant cover declarations (EPUB 2: <meta name="cover">; EPUB 3: properties="cover-image" + <meta name="cover">)
  if (coverItem && coverArchivePath) {
    let coverId = getAttrValue(coverItem, 'id')
    if (!coverId) {
      coverId = 'mimirr-cover-image'
      setAttrValue(coverItem, 'id', coverId)
    }

    const currentProps = (getAttrValue(coverItem, 'properties') ?? '')
      .split(/\s+/)
      .filter(Boolean)
    if (isEpub3) {
      if (!currentProps.includes('cover-image')) {
        currentProps.push('cover-image')
        setAttrValue(coverItem, 'properties', currentProps.join(' '))
        repairs.add('normalized-cover-metadata')
      }
    } else if (currentProps.includes('cover-image')) {
      const remainingProps = currentProps.filter((prop) => prop !== 'cover-image')
      if (remainingProps.length > 0) {
        setAttrValue(coverItem, 'properties', remainingProps.join(' '))
      } else if (coverItem[':@']) {
        delete coverItem[':@']['@_properties']
      }
      repairs.add('normalized-cover-metadata')
    }

    const metaCoverIndices: number[] = []
    metadataChildren.forEach((n, index) => {
      const t = getNodeTagName(n)
      if (
        t !== null &&
        getNodeLocalName(t) === 'meta' &&
        getAttrValue(n, 'name') === 'cover'
      ) {
        metaCoverIndices.push(index)
      }
    })

    if (metaCoverIndices.length === 0) {
      metadataChildren.push({
        meta: [],
        ':@': {
          '@_name': 'cover',
          '@_content': coverId,
        },
      })
      repairs.add('normalized-cover-metadata')
    } else {
      const primaryMetaCover = metadataChildren[metaCoverIndices[0]]
      if (getAttrValue(primaryMetaCover, 'content') !== coverId) {
        setAttrValue(primaryMetaCover, 'content', coverId)
        repairs.add('normalized-cover-metadata')
      }
      if (metaCoverIndices.length > 1) {
        for (let i = metaCoverIndices.length - 1; i >= 1; i -= 1) {
          metadataChildren.splice(metaCoverIndices[i], 1)
        }
        repairs.add('normalized-cover-metadata')
      }
    }
  }

  // 3b. Strip leftover retail/Calibre ASIN identifiers (MOBI-ASIN / ASIN / AMAZON)
  let strippedAsin = false
  for (let i = metadataChildren.length - 1; i >= 0; i -= 1) {
    const node = metadataChildren[i]
    const tag = getNodeTagName(node)
    if (!tag || getNodeLocalName(tag) !== 'identifier') continue

    const scheme = (
      getAttrValue(node, 'opf:scheme') ??
      getAttrValue(node, 'scheme') ??
      ''
    )
      .trim()
      .toLowerCase()
    const textValue = getTextContent(getNodeChildren(node, tag)).trim()

    if (
      STRIPPED_IDENTIFIER_SCHEMES.has(scheme) ||
      /^(?:mobi-asin|asin):/i.test(textValue)
    ) {
      metadataChildren.splice(i, 1)
      strippedAsin = true
    }
  }

  if (strippedAsin) {
    repairs.add('stripped-asin-identifiers')
    const remainingIdNodes = metadataChildren.filter((n) => {
      const t = getNodeTagName(n)
      return t !== null && getNodeLocalName(t) === 'identifier'
    })
    const uniqueIdAttr = getAttrValue(packageNode, 'unique-identifier')?.trim()
    const hasMatchingUniqueId = Boolean(
      uniqueIdAttr &&
        remainingIdNodes.some((n) => getAttrValue(n, 'id') === uniqueIdAttr)
    )

    if (remainingIdNodes.length === 0 || !hasMatchingUniqueId) {
      if (remainingIdNodes.length > 0) {
        const firstRemaining = remainingIdNodes[0]
        const existingId = getAttrValue(firstRemaining, 'id')?.trim()
        if (existingId) {
          setAttrValue(packageNode, 'unique-identifier', existingId)
        } else {
          const targetId = uniqueIdAttr || 'uuid_id'
          setAttrValue(firstRemaining, 'id', targetId)
          if (!uniqueIdAttr) {
            setAttrValue(packageNode, 'unique-identifier', targetId)
          }
        }
      } else {
        const fallbackId = uniqueIdAttr || 'bookid'
        if (!uniqueIdAttr) {
          setAttrValue(packageNode, 'unique-identifier', fallbackId)
        }
        metadataChildren.push({
          'dc:identifier': [{ '#text': `urn:uuid:${crypto.randomUUID()}` }],
          ':@': { '@_id': fallbackId },
        })
      }
    }
  }

  // 4. Refresh dc:identifier UUID on manual Resend or injected cover
  if (options.forceRefreshIdentifier || injectedNewCover) {
    const newUuid = `urn:uuid:${crypto.randomUUID()}`
    const uniqueIdAttr = getAttrValue(packageNode, 'unique-identifier')
    const idNodes = metadataChildren.filter((n) => {
      const t = getNodeTagName(n)
      return t !== null && getNodeLocalName(t) === 'identifier'
    })

    const targetIdNode =
      (uniqueIdAttr
        ? idNodes.find((n) => getAttrValue(n, 'id') === uniqueIdAttr)
        : undefined) ?? idNodes[0]

    if (targetIdNode) {
      const idTag = getNodeTagName(targetIdNode) ?? 'dc:identifier'
      setTextContent(targetIdNode, idTag, newUuid)
    } else {
      const newId = uniqueIdAttr || 'bookid'
      if (!uniqueIdAttr) {
        setAttrValue(packageNode, 'unique-identifier', newId)
      }
      metadataChildren.push({
        'dc:identifier': [{ '#text': newUuid }],
        ':@': { '@_id': newId },
      })
    }
    repairs.add('refreshed-book-uuid')
  }

  // Detect nav.xhtml paths and xhtml media-types from manifest
  const navPathsLower = new Set<string>()
  const xhtmlManifestPathsLower = new Set<string>()
  for (const item of manifestItems) {
    const href = getAttrValue(item, 'href')
    if (!href) continue
    const resolved = resolveArchiveRelativePath(opfDir, href)
    if (!resolved) continue
    const lowerResolved = resolved.toLowerCase()
    const props = (getAttrValue(item, 'properties') ?? '').split(/\s+/)
    if (props.includes('nav')) {
      navPathsLower.add(lowerResolved)
    }
    const mediaType = (getAttrValue(item, 'media-type') ?? '').toLowerCase()
    if (mediaType === 'application/xhtml+xml') {
      xhtmlManifestPathsLower.add(lowerResolved)
    }
  }

  // Persist updated OPF with UTF-8 XML declaration
  const serializedOpf = serializeOpfTree(opfTree)
  entries.set(opfPath, Buffer.from(serializedOpf, 'utf8'))

  // 5. Amazon E999 & Dark-Mode XHTML / TOC / CSS Sanitizer
  const archivePathsLower = new Set(Array.from(entries.keys()).map((k) => k.toLowerCase()))
  const bodyIdsByPathLower = new Map<string, Set<string>>()

  // Pass A: Content XHTML/HTML documents
  for (const [entryPath, buf] of entries.entries()) {
    const lowerPath = entryPath.toLowerCase()
    if (!/\.(xhtml|html|htm)$/i.test(lowerPath)) continue

    const docDir = path.posix.dirname(entryPath) === '.' ? '' : path.posix.dirname(entryPath)
    let text = buf.toString('utf8')
    let docChanged = false

    const { cleaned, changed: bomChanged } = stripBomAndControlChars(text)
    text = cleaned
    if (bomChanged) {
      docChanged = true
      repairs.add('stripped-control-chars')
    }

    if (lowerPath.endsWith('.xhtml') || xhtmlManifestPathsLower.has(lowerPath)) {
      const declRes = ensureUtf8XmlDeclaration(text)
      if (declRes.changed) {
        text = declRes.updated
        docChanged = true
        repairs.add('injected-utf8-xml-header')
      }
    }

    const nbspRes = replaceUndeclaredNbsp(text)
    if (nbspRes.changed) {
      text = nbspRes.updated
      docChanged = true
      repairs.add('fixed-nbsp-entities')
    }

    const bodyMatch = text.match(/<body\b[^>]*\bid\s*=\s*(?:"([^"]+)"|'([^']+)')/i)
    if (bodyMatch) {
      const bodyId = bodyMatch[1] ?? bodyMatch[2]
      if (bodyId) {
        const set = bodyIdsByPathLower.get(lowerPath) ?? new Set<string>()
        set.add(bodyId)
        bodyIdsByPathLower.set(lowerPath, set)
      }
    }

    const imgRes = sanitizeOrphanedImages(text, docDir, archivePathsLower)
    if (imgRes.removedCount > 0) {
      text = imgRes.updated
      docChanged = true
      repairs.add('removed-broken-images')
    }

    if (docChanged) {
      entries.set(entryPath, Buffer.from(text, 'utf8'))
    }
  }

  // Pass B: TOC (.ncx and nav.xhtml)
  for (const [entryPath, buf] of entries.entries()) {
    const lowerPath = entryPath.toLowerCase()
    const isNcx = lowerPath.endsWith('.ncx')
    const isNav = navPathsLower.has(lowerPath)
    if (!isNcx && !isNav) continue

    const tocDir = path.posix.dirname(entryPath) === '.' ? '' : path.posix.dirname(entryPath)
    let text = buf.toString('utf8')
    let tocChanged = false

    const { cleaned, changed: bomChanged } = stripBomAndControlChars(text)
    text = cleaned
    if (bomChanged) {
      tocChanged = true
      repairs.add('stripped-control-chars')
    }

    const declRes = ensureUtf8XmlDeclaration(text)
    if (declRes.changed) {
      text = declRes.updated
      tocChanged = true
      repairs.add('injected-utf8-xml-header')
    }

    const nbspRes = replaceUndeclaredNbsp(text)
    if (nbspRes.changed) {
      text = nbspRes.updated
      tocChanged = true
      repairs.add('fixed-nbsp-entities')
    }

    const attrPattern = isNcx
      ? /(\bsrc\s*=\s*)(["'])([^"'#]+)#([^"']+)\2/gi
      : /(\bhref\s*=\s*)(["'])([^"'#]+)#([^"']+)\2/gi

    const cleanedToc = text.replace(
      attrPattern,
      (fullMatch, prefix: string, quote: string, targetFile: string, fragment: string) => {
        const resolved = resolveArchiveRelativePath(tocDir, targetFile)
        if (!resolved) return fullMatch
        const bodyIds = bodyIdsByPathLower.get(resolved.toLowerCase())
        if (bodyIds && bodyIds.has(fragment)) {
          tocChanged = true
          repairs.add('cleaned-toc-body-fragments')
          return `${prefix}${quote}${targetFile}${quote}`
        }
        return fullMatch
      }
    )

    if (tocChanged) {
      entries.set(entryPath, Buffer.from(cleanedToc, 'utf8'))
    }
  }

  // Pass C: Dark-Mode & Line-Spacing CSS Sanitizer
  for (const [entryPath, buf] of entries.entries()) {
    if (!entryPath.toLowerCase().endsWith('.css')) continue
    const cssText = buf.toString('utf8')
    const { updated, changed } = sanitizeCssForDarkMode(cssText)
    if (changed) {
      entries.set(entryPath, Buffer.from(updated, 'utf8'))
      repairs.add('normalized-dark-mode-css')
    }
  }

  const epubBuffer = await buildCompliantEpubBuffer(entries)

  return {
    epubBuffer,
    entries,
    opfPath,
    repairsApplied: Array.from(repairs),
  }
}
