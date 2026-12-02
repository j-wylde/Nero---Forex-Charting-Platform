import { Readability } from '@mozilla/readability';
import { parseHTML } from 'linkedom';

/** An article as plain text blocks. Never HTML: the page shows text only. */
export interface ArticleBlock { type: 'p' | 'h' | 'li' | 'quote'; text: string }
export interface ArticleBody {
  title: string;
  byline: string;
  blocks: ArticleBlock[];
  /** Characters of text, to judge whether a page was really read. */
  length: number;
}

/** Fewer characters than this means a paywall, a login or a page built by scripts, not an article. */
export const MIN_ARTICLE_CHARS = 500;
const MAX_BLOCKS = 400;
const MAX_CHARS = 60_000;

const squash = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();

/** The main text of a web page, or null when it holds no readable article. */
export function extractArticle(html: string, url: string): ArticleBody | null {
  let parsed: ReturnType<typeof Readability.prototype.parse>;
  try {
    const { document } = parseHTML(html);
    // Readability wants the page's own address to resolve links it keeps.
    try { Object.defineProperty(document, 'baseURI', { value: url }); } catch { /* read-only in some builds */ }
    parsed = new Readability(document as unknown as Document, { charThreshold: 200 }).parse();
  } catch {
    return null;
  }
  if (!parsed?.content) return null;

  const { document: article } = parseHTML(`<body>${parsed.content}</body>`);
  const blocks: ArticleBlock[] = [];
  let length = 0;
  const seen = new Set<string>();
  for (const node of article.querySelectorAll('h1,h2,h3,h4,p,li,blockquote')) {
    // A quote or list item holding paragraphs is read through those, not twice.
    if ((node.tagName === 'BLOCKQUOTE' || node.tagName === 'LI') && node.querySelector('p')) continue;
    const text = squash(node.textContent);
    if (text.length < 2 || seen.has(text)) continue;
    seen.add(text);
    // The page shows the headline already.
    if (!blocks.length && node.tagName.startsWith('H') && text === squash(parsed.title)) continue;
    const tag = node.tagName;
    blocks.push({ type: tag === 'P' ? 'p' : tag === 'LI' ? 'li' : tag === 'BLOCKQUOTE' ? 'quote' : 'h', text });
    length += text.length;
    if (blocks.length >= MAX_BLOCKS || length >= MAX_CHARS) break;
  }
  if (length < MIN_ARTICLE_CHARS) return null;
  return { title: squash(parsed.title), byline: squash(parsed.byline), blocks, length };
}
