"use client";

import { useState } from "react";

interface EntityRow {
  data: Record<string, unknown>;
  dedupeKey: string;
  entityType: string;
  id: string;
  status: string;
  updatedAt: string;
}

export function EntityEditor({
  roomId,
  entity,
}: {
  roomId: string;
  entity: EntityRow;
}) {
  const [dataJson, setDataJson] = useState(
    JSON.stringify(entity.data, null, 2)
  );
  const [message, setMessage] = useState<string | null>(null);

  async function save() {
    setMessage(null);
    const response = await fetch(`/api/rooms/${roomId}/entities/${entity.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        data: JSON.parse(dataJson) as Record<string, unknown>,
        expectedUpdatedAt: entity.updatedAt,
      }),
    });

    if (!response.ok) {
      const payload = (await response.json()) as { error?: string };
      setMessage(payload.error ?? `Save failed (${response.status})`);
      return;
    }

    setMessage("Saved");
    window.location.reload();
  }

  async function cancelEntity() {
    const response = await fetch(`/api/rooms/${roomId}/entities/${entity.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        status: "cancelled",
        expectedUpdatedAt: entity.updatedAt,
      }),
    });

    if (!response.ok) {
      setMessage(`Cancel failed (${response.status})`);
      return;
    }

    window.location.reload();
  }

  return (
    <div style={{ borderTop: "1px solid #ddd", paddingTop: "0.75rem" }}>
      <strong>
        [{entity.status}] {entity.entityType}
      </strong>
      <textarea
        onChange={(event) => setDataJson(event.target.value)}
        rows={4}
        style={{ display: "block", width: "100%", marginTop: 8 }}
        value={dataJson}
      />
      <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
        <button onClick={save} type="button">
          Save
        </button>
        <button onClick={cancelEntity} type="button">
          Cancel entity
        </button>
      </div>
      {message ? <p>{message}</p> : null}
    </div>
  );
}
