const segmenter = (g: "word" | "grapheme") =>
  typeof Intl !== "undefined" && "Segmenter" in Intl
    ? new Intl.Segmenter(undefined, { granularity: g })
    : null;

const wordSegmenter = segmenter("word");
const graphemeSegmenter = segmenter("grapheme");

export function countWords(text: string): number {
  if (wordSegmenter) {
    let n = 0;
    for (const s of wordSegmenter.segment(text)) if (s.isWordLike) n++;
    return n;
  }
  const t = text.trim();
  return t === "" ? 0 : t.split(/\s+/).length;
}

export function countCharacters(text: string): number {
  if (graphemeSegmenter) {
    let n = 0;
    for (const _ of graphemeSegmenter.segment(text)) n++;
    return n;
  }
  return [...text].length;
}
