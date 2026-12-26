import { Fragment, type ReactNode } from 'react'
import { BLOCK_TAGS, INLINE_TAGS, TAG, containsHtml, decodeEntities, stripDroppedContent } from '@/lib/utils/rich-text'

// Renders a book/author description safely. See lib/utils/rich-text.ts for the rules.

type Node = { tag: string; children: (Node | string)[] }

function parse(input: string): Node {
  const html = stripDroppedContent(input)
  const root: Node = { tag: '', children: [] }
  const stack: Node[] = [root]
  let last = 0
  const pushText = (raw: string) => {
    if (raw) stack[stack.length - 1].children.push(decodeEntities(raw))
  }

  for (const match of html.matchAll(TAG)) {
    pushText(html.slice(last, match.index))
    last = match.index + match[0].length
    const closing = match[1] === '/'
    const name = match[2].toLowerCase()

    if (name === 'br') {
      stack[stack.length - 1].children.push({ tag: 'br', children: [] })
      continue
    }
    if (!BLOCK_TAGS.has(name) && !INLINE_TAGS.has(name)) continue // unknown tag: keep its text only

    if (!closing) {
      // Implicit closes, as browsers do: a block start ends an open <p>; a new <li> ends the open <li>.
      let tags = stack.map((n) => n.tag)
      if (BLOCK_TAGS.has(name) && tags.includes('p')) {
        stack.length = tags.lastIndexOf('p')
        tags = stack.map((n) => n.tag)
      }
      if (name === 'li') {
        const li = tags.lastIndexOf('li')
        if (li > Math.max(tags.lastIndexOf('ul'), tags.lastIndexOf('ol'))) stack.length = li
      }
      const node: Node = { tag: name, children: [] }
      stack[stack.length - 1].children.push(node)
      if (match[3] !== '/') stack.push(node)
      continue
    }
    // Closing tag: close up to the matching open tag; ignore strays with no match.
    const at = stack.map((n) => n.tag).lastIndexOf(name)
    if (at > 0) stack.length = at
  }
  pushText(html.slice(last))
  return root
}

const ELEMENT_CLASS: Record<string, string | undefined> = {
  ul: 'list-disc pl-5 space-y-1',
  ol: 'list-decimal pl-5 space-y-1',
  blockquote: 'border-l-2 border-border-light pl-4 italic',
  h1: 'font-medium text-foreground', h2: 'font-medium text-foreground', h3: 'font-medium text-foreground',
  h4: 'font-medium text-foreground', h5: 'font-medium text-foreground', h6: 'font-medium text-foreground',
}

function render(nodes: (Node | string)[]): ReactNode[] {
  return nodes.map((node, i) => {
    if (typeof node === 'string') return <Fragment key={i}>{node}</Fragment>
    const children = render(node.children)
    switch (node.tag) {
      case 'br': return <br key={i} />
      case 'b': case 'strong': return <strong key={i}>{children}</strong>
      case 'i': case 'em': case 'cite': return <em key={i}>{children}</em>
      case 'u': return <u key={i}>{children}</u>
      case 'sup': return <sup key={i}>{children}</sup>
      case 'sub': return <sub key={i}>{children}</sub>
      case 'small': return <small key={i}>{children}</small>
      case 'span': case 'a': return <Fragment key={i}>{children}</Fragment> // links render as text
      case 'ul': return <ul key={i} className={ELEMENT_CLASS.ul}>{children}</ul>
      case 'ol': return <ol key={i} className={ELEMENT_CLASS.ol}>{children}</ol>
      case 'li': return <li key={i}>{children}</li>
      case 'blockquote': return <blockquote key={i} className={ELEMENT_CLASS.blockquote}>{children}</blockquote>
      case 'p': case 'div': return <p key={i}>{children}</p>
      default: return <p key={i} className={ELEMENT_CLASS[node.tag]}>{children}</p> // h1-h6
    }
  })
}

/**
 * Renders a description that may be HTML or plain text. With block tags (<p>, <ul>, <br>...)
 * the HTML decides the layout; otherwise line breaks in the text are kept.
 */
export function RichText({ text, className }: { text: string; className?: string }) {
  const html = containsHtml(text)
  const hasBlocks = html && /<\/?\s*(p|div|ul|ol|li|blockquote|h[1-6]|br)\b/i.test(text)
  const base = hasBlocks ? 'space-y-3' : 'whitespace-pre-line'
  return (
    <div className={[base, className].filter(Boolean).join(' ')}>
      {html ? render(parse(text.trim()).children) : decodeEntities(text)}
    </div>
  )
}
