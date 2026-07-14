"use client";

import { useState } from "react";
import { apiFetch } from "../../lib/api-client";

interface RoomEnabledToggleProps {
  enabled: boolean;
  roomId: string;
}

export function RoomEnabledToggle({ roomId, enabled }: RoomEnabledToggleProps) {
  const [isEnabled, setIsEnabled] = useState(enabled);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function toggleEnabled() {
    setError(null);
    setLoading(true);
    const next = !isEnabled;

    const result = await apiFetch(`/api/rooms/${roomId}`, {
      method: "PATCH",
      body: JSON.stringify({ enabled: next }),
    });

    setLoading(false);

    if (!result.ok) {
      setError(result.error ?? "Failed to update room");
      return;
    }

    setIsEnabled(next);
  }

  return (
    <div>
      <label>
        <input
          checked={isEnabled}
          disabled={loading}
          onChange={toggleEnabled}
          type="checkbox"
        />{" "}
        {isEnabled ? "On" : "Off"}
      </label>
      {error ? <p style={{ color: "crimson", marginTop: "0.25rem" }}>{error}</p> : null}
    </div>
  );
}
