"use client";

import { useState } from "react";
import { apiFetch } from "../../lib/api-client";

interface BotRowActionsProps {
  botId: string;
  enabled: boolean;
}

export function BotRowActions({ botId, enabled }: BotRowActionsProps) {
  const [isEnabled, setIsEnabled] = useState(enabled);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function toggleEnabled() {
    setError(null);
    setLoading(true);
    const next = !isEnabled;

    const result = await apiFetch(`/api/bots/${botId}`, {
      method: "PATCH",
      body: JSON.stringify({ enabled: next }),
    });

    setLoading(false);

    if (!result.ok) {
      setError(result.error ?? "Failed to update bot");
      return;
    }

    setIsEnabled(next);
  }

  async function handleDelete() {
    if (!window.confirm("Delete this bot? Its webhook will be removed from Telegram.")) {
      return;
    }

    setError(null);
    setLoading(true);

    const result = await apiFetch(`/api/bots/${botId}`, {
      method: "DELETE",
    });

    setLoading(false);

    if (!result.ok) {
      setError(result.error ?? "Failed to delete bot");
      return;
    }

    window.location.reload();
  }

  return (
    <div>
      <label style={{ marginRight: "1rem" }}>
        <input
          checked={isEnabled}
          disabled={loading}
          onChange={toggleEnabled}
          type="checkbox"
        />{" "}
        Enabled
      </label>
      <button disabled={loading} onClick={handleDelete} type="button">
        Delete
      </button>
      {error ? <p style={{ color: "crimson", marginTop: "0.25rem" }}>{error}</p> : null}
    </div>
  );
}
