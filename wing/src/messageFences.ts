export function* messageFences(text: string) {
  const lines = /^ {0,3}(`{3,}|~{3,})([^\r\n]*)(?:\r?\n|$)/gm;
  let open: { start: number; content: number; marker: string; info: string; ordinal: number } | undefined;
  let ordinal = 0;
  for (const match of text.matchAll(lines)) {
    const [line, marker, info] = match;
    const start = match.index;
    if (!open) {
      if (marker[0] === "`" && info.includes("`")) continue;
      open = { start, content: start + line.length, marker, info: info.trim(), ordinal: ordinal++ };
    } else if (marker[0] === open.marker[0] && marker.length >= open.marker.length && !info.trim()) {
      yield { ...open, close: { start, end: start + line.length } };
      open = undefined;
    }
  }
  if (open) yield { ...open, close: undefined };
}
