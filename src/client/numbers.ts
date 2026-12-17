/** Text with its numbers ("+1/+1", "3", "1/2/3") set in the number font, whose 4 and 1 read clearly. */
export function numbered(text: string): (Node | string)[] {
  const out: (Node | string)[] = [];
  let at = 0;
  for (const m of text.matchAll(/[+\u2212-]?\d+(?:\/[+\u2212-]?\d+)*/g)) {
    if (m.index! > at) out.push(text.slice(at, m.index));
    const n = document.createElement('span');
    n.className = 'n';
    n.textContent = m[0];
    out.push(n);
    at = m.index! + m[0].length;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}
