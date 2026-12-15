const CYRILLIC_TO_LATIN: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  ѓ: 'gj',
  е: 'e',
  ж: 'zh',
  з: 'z',
  ѕ: 'dz',
  и: 'i',
  ј: 'j',
  к: 'k',
  л: 'l',
  љ: 'lj',
  м: 'm',
  н: 'n',
  њ: 'nj',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  ќ: 'kj',
  у: 'u',
  ф: 'f',
  х: 'h',
  ц: 'c',
  ч: 'ch',
  џ: 'dj',
  ш: 'sh',
}

export function transliterateToLatin(input: string): string {
  let output = ''
  for (const char of input.toLowerCase()) {
    output += CYRILLIC_TO_LATIN[char] ?? char
  }
  return output
}

/** Diacritic-free, transliterated, lowercase text for tolerant option/category search. */
export function foldText(input: string): string {
  return transliterateToLatin(input)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’'`]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

export function matchesFoldedQuery(foldedHaystack: string, query: string): boolean {
  const foldedQuery = foldText(query)
  if (!foldedQuery) return true
  return foldedQuery.split(' ').every((term) => foldedHaystack.includes(term))
}
