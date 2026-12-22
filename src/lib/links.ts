/** Web links written in a note: http(s)://… and www.… (trailing punctuation left out). */
export function findLinks(text: string | null | undefined): string[] {
  if (!text) return [];
  const out: string[] = [];
  for (const m of text.matchAll(/\b(?:https?:\/\/|www\.)[^\s<>"']+/gi)) {
    const raw = m[0].replace(/[),.;:!?\]}>'"”’]+$/, "");
    const url = /^www\./i.test(raw) ? `https://${raw}` : raw;
    if (!out.includes(url)) out.push(url);
  }
  return out;
}

/** "https://www.notion.so/abc/def" → "notion.so/abc/def" for a short label. */
export function linkLabel(url: string): string {
  return url.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/$/, "");
}
