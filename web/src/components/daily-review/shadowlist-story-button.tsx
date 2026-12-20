"use client";

import { useState } from "react";
import { exportShadowlistPngAction } from "@/app/shadowlist/actions";

// Story-format PNG of the day's shadowlist. Moved here from the old
// /shadowlist page (removed 2026-12-19) so the export survives the page.
export function ShadowlistStoryButton({ tradeDate }: { tradeDate: string }) {
  const [state, setState] = useState<{ busy: boolean; error?: string }>({ busy: false });
  async function download() {
    setState({ busy: true });
    const result = await exportShadowlistPngAction(tradeDate);
    if (result.error || !result.data) return setState({ busy: false, error: result.error ?? "Export fehlgeschlagen." });
    const link = document.createElement("a");
    link.href = result.data;
    link.download = `Shadowlist_${tradeDate}.png`;
    link.click();
    setState({ busy: false });
  }
  return (
    <div className="review-story-export">
      {state.error && <small className="text-negative">{state.error}</small>}
      <button type="button" onClick={() => void download()} disabled={state.busy}>
        {state.busy ? "Exportiert …" : "Shadowlist als Story-PNG"}
      </button>
    </div>
  );
}
