/** Utilidades para menciones @usuario del chat. */

export interface MentionSegment {
  text: string;
  mention: boolean;
}

/** Mismo formato de apodo que valida el servidor: a-z 0-9 _ - (3 a 20). */
const MENTION_RE = /@([a-zA-Z0-9_-]{3,20})/g;

/** Divide un mensaje en texto plano y menciones, para resaltarlas. */
export function mentionSegments(body: string): MentionSegment[] {
  const out: MentionSegment[] = [];
  let last = 0;
  for (const match of body.matchAll(MENTION_RE)) {
    const index = match.index;
    if (index > last) out.push({ text: body.slice(last, index), mention: false });
    out.push({ text: match[0], mention: true });
    last = index + match[0].length;
  }
  if (last < body.length) out.push({ text: body.slice(last), mention: false });
  return out.length > 0 ? out : [{ text: body, mention: false }];
}

/** Devuelve las menciones que no se habían visto antes. */
export function unseenMentions<T extends { id: string; read_at: string }>(
  seen: ReadonlySet<string>,
  list: T[],
): T[] {
  return list.filter((m) => m.read_at === "" && !seen.has(m.id));
}
