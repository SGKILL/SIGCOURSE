import { parseTerms } from "../lib/terms";

export function TermsView({ body, className = "" }: { body: string; className?: string }) {
  return (
    <div className={`space-y-0.5 ${className}`}>
      {parseTerms(body).map((line, i) => {
        if (line.kind === "blank") return <div key={i} className="h-1.5" />;
        if (line.kind === "title") return <p key={i} className="text-primary text-sm font-bold term-glow">{line.text}</p>;
        if (line.kind === "section") return <p key={i} className="text-primary text-xs mt-2">{line.text}</p>;
        if (line.kind === "item") {
          return (
            <p key={i} className="text-text/85 pl-3">
              <span className="text-primary">•</span> {line.text}
            </p>
          );
        }
        if (line.kind === "quote") {
          return <p key={i} className="text-dim pl-2 border-l border-dim/40">{line.text}</p>;
        }
        return <p key={i} className="text-dim text-[11px] leading-relaxed">{line.text}</p>;
      })}
    </div>
  );
}
