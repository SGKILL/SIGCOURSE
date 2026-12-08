export type TermsKind = "title" | "section" | "item" | "quote" | "text" | "blank";

export interface TermsLine {
  text: string;
  kind: TermsKind;
}

function inline(s: string): string {
  return s
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
}

/** Convierte el markdown de los términos en líneas tipadas para la terminal y la UI. */
export function parseTerms(md: string): TermsLine[] {
  const out: TermsLine[] = [];
  for (const raw of md.replace(/\r\n/g, "\n").split("\n")) {
    const line = raw.trimEnd();
    const trimmed = line.trim();
    if (trimmed === "") {
      out.push({ text: "", kind: "blank" });
      continue;
    }
    if (trimmed.startsWith("### ")) {
      out.push({ text: inline(trimmed.slice(4)), kind: "section" });
      continue;
    }
    if (trimmed.startsWith("## ")) {
      out.push({ text: inline(trimmed.slice(3)), kind: "section" });
      continue;
    }
    if (trimmed.startsWith("# ")) {
      out.push({ text: inline(trimmed.slice(2)), kind: "title" });
      continue;
    }
    if (/^[-*]\s+/.test(trimmed)) {
      out.push({ text: inline(trimmed.replace(/^[-*]\s+/, "")), kind: "item" });
      continue;
    }
    if (trimmed.startsWith("> ")) {
      out.push({ text: inline(trimmed.slice(2)), kind: "quote" });
      continue;
    }
    out.push({ text: inline(trimmed), kind: "text" });
  }
  return out;
}
