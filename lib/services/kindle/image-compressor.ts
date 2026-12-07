import path from 'path'
import sharp from 'sharp'
import {
  buildCompliantEpubBuffer,
  createXmlBuilder,
  createXmlParser,
  findFirstElementByLocalName,
  getAttrValue,
  getNodeChildren,
  getNodeLocalName,
  getNodeTagName,
  KindlePipelineError,
  resolveArchiveRelativePath,
  setAttrValue,
  toRelativeHref,
  type OrderedXmlNode,
} from './epub-preflight'

export const DEFAULT_MAX_KINDLE_ATTACHMENT_BYTES = 17 * 1024 * 1024 // 17.0 MiB = 17,825,792 bytes

const PASS1_JPEG_THRESHOLD = 250 * 1024
const PASS1_PNG_THRESHOLD = 400 * 1024
const PASS2_INTERIOR_IMAGE_THRESHOLD = 120 * 1024
const PASS2_COVER_IMAGE_THRESHOLD = 250 * 1024
const PASS2_FONT_THRESHOLD = 200 * 1024

const XML_HEADER = '<?xml version="1.0" encoding="utf-8"?>'

function chooseNonCollidingJpgPath(
  entries: Map<string, Buffer>,
  pngPath: string
): string {
  const base = pngPath.replace(/\.png$/i, '')
  let candidate = `${base}.jpg`
  let suffix = 1
  while (entries.has(candidate)) {
    candidate = `${base}-${suffix}.jpg`
    suffix += 1
  }
  return candidate
}

function replaceBasenameReferences(
  entries: Map<string, Buffer>,
  oldArchivePath: string,
  newArchivePath: string
): void {
  const oldBasename = path.posix.basename(oldArchivePath)
  const newBasename = path.posix.basename(newArchivePath)
  if (!oldBasename || oldBasename === newBasename) return

  const escapedOld = oldBasename.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const quotedRegex = new RegExp(`(["'(])${escapedOld}(["')])`, 'g')
  const slashRegex = new RegExp(`(/)${escapedOld}(["')])`, 'g')

  for (const [entryPath, buf] of entries.entries()) {
    if (!/\.(xhtml|html|htm|css|svg|ncx)$/i.test(entryPath)) continue
    const text = buf.toString('utf8')
    if (!text.includes(oldBasename)) continue
    const updated = text
      .replace(quotedRegex, `$1${newBasename}$2`)
      .replace(slashRegex, `$1${newBasename}$2`)
    if (updated !== text) {
      entries.set(entryPath, Buffer.from(updated, 'utf8'))
    }
  }
}

function stripFontFaceRulesForFile(css: string, fontBasename: string): string {
  const escaped = fontBasename.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const fontFaceRegex = /@font-face\s*\{[^}]*\}/gi
  return css.replace(fontFaceRegex, (block) =>
    new RegExp(escaped, 'i').test(block) ? '' : block
  )
}

interface ParsedOpfManifest {
  opfTree: OrderedXmlNode[]
  opfDir: string
  manifestChildren: OrderedXmlNode[]
  coverPath: string | null
}

function parseOpfManifest(entries: Map<string, Buffer>, opfPath: string): ParsedOpfManifest {
  const opfBuf = entries.get(opfPath)
  if (!opfBuf) {
    throw new KindlePipelineError({
      code: 'CORRUPT_EBOOK',
      message: `OPF missing during compression: ${opfPath}`,
      userMessage: 'eBook package OPF file is missing',
    })
  }

  const opfDir = path.posix.dirname(opfPath) === '.' ? '' : path.posix.dirname(opfPath)
  const opfTree = createXmlParser(true).parse(opfBuf.toString('utf8')) as OrderedXmlNode[]
  const packageNode = findFirstElementByLocalName(opfTree, 'package')
  if (!packageNode) {
    throw new KindlePipelineError({
      code: 'CORRUPT_EBOOK',
      message: 'OPF missing <package> element during compression',
      userMessage: 'eBook package OPF is malformed',
    })
  }

  const packageTag = getNodeTagName(packageNode) ?? 'package'
  const packageChildren = getNodeChildren(packageNode, packageTag)
  const metadataNode = findFirstElementByLocalName(packageChildren, 'metadata')
  const manifestNode = findFirstElementByLocalName(packageChildren, 'manifest')

  const metadataChildren = metadataNode
    ? getNodeChildren(metadataNode, getNodeTagName(metadataNode) ?? 'metadata')
    : []
  const manifestChildren = manifestNode
    ? getNodeChildren(manifestNode, getNodeTagName(manifestNode) ?? 'manifest')
    : []

  const metaCoverNode = metadataChildren.find((n) => {
    const t = getNodeTagName(n)
    return (
      t !== null &&
      getNodeLocalName(t) === 'meta' &&
      getAttrValue(n, 'name') === 'cover'
    )
  })
  const metaCoverId = metaCoverNode ? getAttrValue(metaCoverNode, 'content') : undefined

  let coverPath: string | null = null
  for (const node of manifestChildren) {
    const t = getNodeTagName(node)
    if (!t || getNodeLocalName(t) !== 'item') continue
    const props = (getAttrValue(node, 'properties') ?? '').split(/\s+/)
    const isCover =
      props.includes('cover-image') ||
      (metaCoverId !== undefined && getAttrValue(node, 'id') === metaCoverId)
    if (isCover) {
      const href = getAttrValue(node, 'href') ?? ''
      coverPath = resolveArchiveRelativePath(opfDir, href)
      if (coverPath) break
    }
  }

  return { opfTree, opfDir, manifestChildren, coverPath }
}

function saveOpfTree(
  entries: Map<string, Buffer>,
  opfPath: string,
  opfTree: OrderedXmlNode[]
): void {
  const xml = `${XML_HEADER}\n${createXmlBuilder(true).build(opfTree)}`
  entries.set(opfPath, Buffer.from(xml, 'utf8'))
}

function updateManifestImagePath(
  manifestChildren: OrderedXmlNode[],
  opfDir: string,
  oldArchivePath: string,
  newArchivePath: string
): void {
  const newHref = toRelativeHref(opfDir, newArchivePath)
  for (const node of manifestChildren) {
    const t = getNodeTagName(node)
    if (!t || getNodeLocalName(t) !== 'item') continue
    const href = getAttrValue(node, 'href')
    if (!href) continue
    const resolved = resolveArchiveRelativePath(opfDir, href)
    if (resolved && resolved.toLowerCase() === oldArchivePath.toLowerCase()) {
      setAttrValue(node, 'href', newHref)
      setAttrValue(node, 'media-type', 'image/jpeg')
    }
  }
}

export interface CompressionResult {
  buffer: Buffer
  compressed: boolean
  passesRun: 0 | 1 | 2
  repairsApplied: string[]
}

export async function compressEpubToTargetSize(params: {
  entries: Map<string, Buffer>
  opfPath: string
  currentBuffer?: Buffer
  maxBytes?: number
}): Promise<CompressionResult> {
  const maxBytes = params.maxBytes ?? DEFAULT_MAX_KINDLE_ATTACHMENT_BYTES
  const initialBuffer =
    params.currentBuffer ?? (await buildCompliantEpubBuffer(params.entries))

  if (initialBuffer.length <= maxBytes) {
    return {
      buffer: initialBuffer,
      compressed: false,
      passesRun: 0,
      repairsApplied: [],
    }
  }

  sharp.cache(false)
  const repairs: string[] = []
  const opfState = parseOpfManifest(params.entries, params.opfPath)
  let opfDirty = false

  // Pass 1: Kindle Paperwhite/Colorsoft native dimensions (1264x1680) sequentially
  const pass1Keys = Array.from(params.entries.keys())
  for (const entryPath of pass1Keys) {
    const buf = params.entries.get(entryPath)
    if (!buf) continue
    const lower = entryPath.toLowerCase()

    if (/\.(jpe?g)$/i.test(lower) && buf.length > PASS1_JPEG_THRESHOLD) {
      try {
        const resized = await sharp(buf)
          .resize({
            width: 1264,
            height: 1680,
            fit: 'inside',
            withoutEnlargement: true,
          })
          .jpeg({ quality: 75, progressive: true, mozjpeg: true })
          .toBuffer()

        if (resized.length < buf.length) {
          params.entries.set(entryPath, resized)
        }
      } catch {
        // Leave undecodable image untouched
      }
      continue
    }

    if (lower.endsWith('.png') && buf.length > PASS1_PNG_THRESHOLD) {
      try {
        const stats = await sharp(buf).stats()
        if (stats.isOpaque) {
          const jpgBuf = await sharp(buf)
            .resize({
              width: 1264,
              height: 1680,
              fit: 'inside',
              withoutEnlargement: true,
            })
            .jpeg({ quality: 75, progressive: true, mozjpeg: true })
            .toBuffer()

          if (jpgBuf.length < buf.length) {
            const newJpgPath = chooseNonCollidingJpgPath(params.entries, entryPath)
            params.entries.delete(entryPath)
            params.entries.set(newJpgPath, jpgBuf)
            updateManifestImagePath(
              opfState.manifestChildren,
              opfState.opfDir,
              entryPath,
              newJpgPath
            )
            replaceBasenameReferences(params.entries, entryPath, newJpgPath)
            if (
              opfState.coverPath &&
              opfState.coverPath.toLowerCase() === entryPath.toLowerCase()
            ) {
              opfState.coverPath = newJpgPath
            }
            opfDirty = true
          }
        } else {
          const resizedPng = await sharp(buf)
            .resize({
              width: 1264,
              height: 1680,
              fit: 'inside',
              withoutEnlargement: true,
            })
            .png({ compressionLevel: 9, palette: true })
            .toBuffer()
          if (resizedPng.length < buf.length) {
            params.entries.set(entryPath, resizedPng)
          }
        }
      } catch {
        // Leave undecodable PNG untouched
      }
    }
  }

  if (opfDirty) {
    saveOpfTree(params.entries, params.opfPath, opfState.opfTree)
    opfDirty = false
  }
  repairs.push('compressed-images-pass1')

  const pass1Buffer = await buildCompliantEpubBuffer(params.entries)
  if (pass1Buffer.length <= maxBytes) {
    return {
      buffer: pass1Buffer,
      compressed: true,
      passesRun: 1,
      repairsApplied: repairs,
    }
  }

  // Pass 2: Aggressive interior downscaling (1000x1400, q60) + unreferenced & large font pruning
  const pass2Keys = Array.from(params.entries.keys())
  for (const entryPath of pass2Keys) {
    const buf = params.entries.get(entryPath)
    if (!buf) continue
    const lower = entryPath.toLowerCase()
    const isCover =
      opfState.coverPath !== null &&
      opfState.coverPath.toLowerCase() === lower

    if (/\.(jpe?g)$/i.test(lower)) {
      const threshold = isCover
        ? PASS2_COVER_IMAGE_THRESHOLD
        : PASS2_INTERIOR_IMAGE_THRESHOLD
      if (buf.length > threshold) {
        try {
          const resized = await sharp(buf)
            .resize({
              width: 1000,
              height: 1400,
              fit: 'inside',
              withoutEnlargement: true,
            })
            .jpeg({ quality: isCover ? 65 : 60, progressive: true, mozjpeg: true })
            .toBuffer()
          if (resized.length < buf.length) {
            params.entries.set(entryPath, resized)
          }
        } catch {
          // Leave untouched if corrupt
        }
      }
      continue
    }

    if (lower.endsWith('.png') && buf.length > PASS2_INTERIOR_IMAGE_THRESHOLD) {
      try {
        const stats = await sharp(buf).stats()
        if (stats.isOpaque) {
          const jpgBuf = await sharp(buf)
            .resize({
              width: 1000,
              height: 1400,
              fit: 'inside',
              withoutEnlargement: true,
            })
            .jpeg({ quality: isCover ? 65 : 60, progressive: true, mozjpeg: true })
            .toBuffer()
          if (jpgBuf.length < buf.length) {
            const newJpgPath = chooseNonCollidingJpgPath(params.entries, entryPath)
            params.entries.delete(entryPath)
            params.entries.set(newJpgPath, jpgBuf)
            updateManifestImagePath(
              opfState.manifestChildren,
              opfState.opfDir,
              entryPath,
              newJpgPath
            )
            replaceBasenameReferences(params.entries, entryPath, newJpgPath)
            if (isCover) {
              opfState.coverPath = newJpgPath
            }
            opfDirty = true
          }
        } else {
          const resizedPng = await sharp(buf)
            .resize({
              width: 1000,
              height: 1400,
              fit: 'inside',
              withoutEnlargement: true,
            })
            .png({ compressionLevel: 9, palette: true })
            .toBuffer()
          if (resizedPng.length < buf.length) {
            params.entries.set(entryPath, resizedPng)
          }
        }
      } catch {
        // Leave untouched if corrupt
      }
    }
  }

  // Collect manifest-referenced paths to prune unreferenced junk files
  const manifestPathsLower = new Set<string>()
  for (const node of opfState.manifestChildren) {
    const t = getNodeTagName(node)
    if (!t || getNodeLocalName(t) !== 'item') continue
    const href = getAttrValue(node, 'href')
    if (!href) continue
    const resolved = resolveArchiveRelativePath(opfState.opfDir, href)
    if (resolved) {
      manifestPathsLower.add(resolved.toLowerCase())
    }
  }

  for (const entryPath of Array.from(params.entries.keys())) {
    const lower = entryPath.toLowerCase()
    if (
      lower === 'mimetype' ||
      lower.startsWith('meta-inf/') ||
      lower === params.opfPath.toLowerCase() ||
      manifestPathsLower.has(lower)
    ) {
      continue
    }
    params.entries.delete(entryPath)
  }

  // Strip embedded body font files > 200 KB and their @font-face rules
  const removedFontBasenames: string[] = []
  for (const entryPath of Array.from(params.entries.keys())) {
    if (!/\.(ttf|otf|woff2?)$/i.test(entryPath)) continue
    const buf = params.entries.get(entryPath)
    if (!buf || buf.length <= PASS2_FONT_THRESHOLD) continue

    params.entries.delete(entryPath)
    removedFontBasenames.push(path.posix.basename(entryPath))

    for (let i = opfState.manifestChildren.length - 1; i >= 0; i -= 1) {
      const node = opfState.manifestChildren[i]
      const t = getNodeTagName(node)
      if (!t || getNodeLocalName(t) !== 'item') continue
      const href = getAttrValue(node, 'href')
      if (!href) continue
      const resolved = resolveArchiveRelativePath(opfState.opfDir, href)
      if (resolved && resolved.toLowerCase() === entryPath.toLowerCase()) {
        opfState.manifestChildren.splice(i, 1)
        opfDirty = true
      }
    }
  }

  if (removedFontBasenames.length > 0) {
    for (const [entryPath, buf] of params.entries.entries()) {
      if (!entryPath.toLowerCase().endsWith('.css')) continue
      let cssText = buf.toString('utf8')
      const original = cssText
      for (const fontName of removedFontBasenames) {
        cssText = stripFontFaceRulesForFile(cssText, fontName)
      }
      if (cssText !== original) {
        params.entries.set(entryPath, Buffer.from(cssText, 'utf8'))
      }
    }
  }

  if (opfDirty) {
    saveOpfTree(params.entries, params.opfPath, opfState.opfTree)
  }
  repairs.push('compressed-images-pass2')

  const pass2Buffer = await buildCompliantEpubBuffer(params.entries)
  if (pass2Buffer.length > maxBytes) {
    const limitMiB = (maxBytes / (1024 * 1024)).toFixed(1)
    const actualMiB = (pass2Buffer.length / (1024 * 1024)).toFixed(1)
    throw new KindlePipelineError({
      code: 'FILE_TOO_LARGE_AFTER_COMPRESSION',
      retryable: false,
      message: `Compressed EPUB size (${pass2Buffer.length} bytes) exceeds limit (${maxBytes} bytes)`,
      userMessage: `Book exceeds ${limitMiB} MiB email limit even after image compression (${actualMiB} MiB)`,
    })
  }

  return {
    buffer: pass2Buffer,
    compressed: true,
    passesRun: 2,
    repairsApplied: repairs,
  }
}
