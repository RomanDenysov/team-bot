"use client";

import { useState } from "react";
import { apiFetch } from "../../lib/api-client";

export function AddBotForm() {
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setLoading(true);

    const result = await apiFetch("/api/bots", {
      method: "POST",
      body: JSON.stringify({ token }),
    });

    setLoading(false);

    if (!result.ok) {
      setError(result.error ?? "Failed to add bot");
      return;
    }

    window.location.reload();
  }

  return (
    <form onSubmit={handleSubmit} style={{ marginBottom: "2rem" }}>
      <label htmlFor="bot-token" style={{ display: "block", marginBottom: "0.5rem" }}>
        Bot token from BotFather
      </label>
      <div style={{ display: "flex", gap: "0.5rem", maxWidth: "32rem" }}>
        <input
          id="bot-token"
          type="password"
          autoComplete="off"
          value={token}
          onChange={(event) => setToken(event.target.value)}
          placeholder="123456:ABC..."
          required
          style={{ flex: 1, padding: "0.5rem" }}
        />
        <button disabled={loading || token.length === 0} type="submit">
          {loading ? "Adding…" : "Add bot"}
        </button>
      </div>
      {error ? (
        <p style={{ color: "crimson", marginTop: "0.5rem" }}>{error}</p>
      ) : null}
    </form>
  );
}
