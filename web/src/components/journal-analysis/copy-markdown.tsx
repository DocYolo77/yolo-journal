"use client";

import { useState } from "react";

export function CopyMarkdown({ markdown }: { markdown: string }) {
  const [result, setResult] = useState<"idle" | "copied" | "manual">("idle");

  async function copy() {
    try {
      await navigator.clipboard.writeText(markdown);
      setResult("copied");
    } catch {
      setResult("manual");
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={copy} className="rounded-md border border-border px-3 py-2 text-sm font-medium hover:bg-surface-hover">
          Markdown kopieren
        </button>
        <span role="status" className="text-sm text-muted-foreground">
          {result === "copied" ? "In Zwischenablage kopiert." : result === "manual" ? "Markdown zum manuellen Kopieren." : ""}
        </span>
      </div>
      {result === "manual" && (
        <textarea readOnly aria-label="Markdown zum Kopieren" rows={8} value={markdown}
          onFocus={(event) => event.currentTarget.select()}
          className="w-full rounded-md border border-border bg-background p-3 font-mono text-sm" />
      )}
    </div>
  );
}
