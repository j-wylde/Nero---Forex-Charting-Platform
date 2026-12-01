/**
 * A watchlist is one ordered list of entries. An entry is a market's id, or a
 * section heading written "###Name" (the form used by common watchlist files).
 * A section holds the markets after its heading, up to the next heading.
 */
export const SECTION_MARK = '###';
export const SECTION_NAME_LENGTH = 40;
export const MAX_SECTIONS = 40;

export const isSection = (entry: string) => entry.startsWith(SECTION_MARK);
export const sectionName = (entry: string) => entry.slice(SECTION_MARK.length);

/** The heading entry for a typed name, or null if nothing usable is left. */
export function sectionEntry(input: string): string | null {
  // Commas and line breaks separate entries in watchlist files.
  const name = input.replace(/^[#\s]+/, '').replace(/[,;\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, SECTION_NAME_LENGTH).trim();
  return name ? SECTION_MARK + name : null;
}

export const countSections = (entries: readonly string[]) => entries.filter(isSection).length;

const symbolCache = new WeakMap<readonly string[], string[]>();

/** The markets of a list, without its headings. The same list gives the same array. */
export function onlySymbols(entries: readonly string[]): string[] {
  let symbols = symbolCache.get(entries);
  if (!symbols) {
    symbols = entries.filter((e) => !isSection(e));
    symbolCache.set(entries, symbols);
  }
  return symbols;
}

export interface Group {
  /** The heading entry, or null for markets above the first heading. */
  section: string | null;
  symbols: string[];
}

export function groupEntries(entries: readonly string[]): Group[] {
  const groups: Group[] = [{ section: null, symbols: [] }];
  for (const entry of entries) {
    if (isSection(entry)) groups.push({ section: entry, symbols: [] });
    else groups[groups.length - 1].symbols.push(entry);
  }
  return groups[0].symbols.length || groups.length === 1 ? groups : groups.slice(1);
}

/** Adds a market at the end of a section; null means above the first heading. */
export function insertIntoSection(entries: readonly string[], symbol: string, section: string | null): string[] {
  const next = entries.filter((e) => e !== symbol);
  const start = section === null ? -1 : next.indexOf(section);
  if (section !== null && start < 0) return [...next, symbol];
  const end = next.findIndex((e, i) => i > start && isSection(e));
  next.splice(end < 0 ? next.length : end, 0, symbol);
  return next;
}

/** Moves one entry so that it ends up at `toIndex`. */
export function moveEntry(entries: readonly string[], entry: string, toIndex: number): string[] {
  if (!entries.includes(entry)) return [...entries];
  const next = entries.filter((e) => e !== entry);
  next.splice(Math.max(0, Math.min(toIndex, next.length)), 0, entry);
  return next;
}

/**
 * Moves a heading with its markets to just above another heading, or to the end
 * when `before` is null.
 */
export function moveSection(entries: readonly string[], section: string, before: string | null): string[] {
  const start = entries.indexOf(section);
  if (start < 0 || section === before) return [...entries];
  const found = entries.findIndex((e, i) => i > start && isSection(e));
  const end = found < 0 ? entries.length : found;
  const block = entries.slice(start, end);
  const rest = [...entries.slice(0, start), ...entries.slice(end)];
  const at = before === null ? -1 : rest.indexOf(before);
  rest.splice(at < 0 ? rest.length : at, 0, ...block);
  return rest;
}

/** The key under which a list's collapsed section is remembered. */
export const collapseKey = (list: string, section: string) => `${list}\n${section}`;
