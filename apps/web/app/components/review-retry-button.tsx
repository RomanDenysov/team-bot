"use client";

import { useState } from "react";

export function ReviewRetryButton({
  roomId,
  reviewId,
}: {
  roomId: string;
  reviewId: string;
}) {
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function retry() {
    setLoading(true);
    setMessage(null);

    const response = await fetch(
      `/api/rooms/${roomId}/review/${reviewId}/retry`,
      {
        method: "POST",
        credentials: "include",
      }
    );

    setLoading(false);

    if (!response.ok) {
      const payload = (await response.json()) as { error?: string };
      setMessage(payload.error ?? `Retry failed (${response.status})`);
      return;
    }

    const payload = (await response.json()) as { draftCount?: number };
    setMessage(`Retry complete (${payload.draftCount ?? 0} drafts)`);
    window.location.reload();
  }

  return (
    <div style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
      <button disabled={loading} onClick={retry} type="button">
        {loading ? "Retrying…" : "Retry extraction"}
      </button>
      {message ? <span>{message}</span> : null}
    </div>
  );
}
