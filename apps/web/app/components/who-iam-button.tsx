"use client";

import { useState } from "react";
import { apiFetch } from "../../lib/api-client";

interface WhoAmIResponse {
  organizationIds: string[];
  session: {
    activeOrganizationId: string | null;
    resolvedOrganizationId: string | null;
  };
  user: {
    email: string;
    id: string;
    name: string;
  };
}

export function WhoIamButton() {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [payload, setPayload] = useState<WhoAmIResponse | null>(null);

  async function handleClick() {
    if (open) {
      setOpen(false);
      return;
    }

    setLoading(true);
    setError(null);

    const result = await apiFetch<WhoAmIResponse>("/api/whoami");
    setLoading(false);

    if (!result.ok) {
      setError(result.error ?? "Failed to load session");
      setOpen(true);
      return;
    }

    setPayload(result.data ?? null);
    setOpen(true);
  }

  return (
    <div style={{ position: "relative" }}>
      <button
        disabled={loading}
        onClick={handleClick}
        style={{
          fontSize: "0.75rem",
          padding: "0.25rem 0.5rem",
        }}
        type="button"
      >
        {loading ? "…" : "whoIam"}
      </button>
      {open ? (
        <pre
          style={{
            background: "#f5f5f5",
            border: "1px solid #ddd",
            borderRadius: 4,
            fontSize: "0.75rem",
            margin: 0,
            marginTop: "0.25rem",
            maxWidth: "20rem",
            overflow: "auto",
            padding: "0.5rem",
            position: "absolute",
            right: 0,
            zIndex: 10,
          }}
        >
          {error
            ? error
            : JSON.stringify(payload, null, 2) ?? "No session data"}
        </pre>
      ) : null}
    </div>
  );
}
