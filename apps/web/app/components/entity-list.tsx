import { EntityEditor } from "./entity-editor";
import { StatusBadge } from "./status-badge";
import { formatEntityPreview } from "../../lib/format";

export interface EntityRow {
  createdAt: string;
  data: Record<string, unknown>;
  dedupeKey: string;
  entityType: string;
  id: string;
  status: string;
  updatedAt: string;
}

export function EntityList({
  entities,
  roomId,
}: {
  entities: EntityRow[];
  roomId: string;
}) {
  const active = entities.filter((entity) => entity.status === "active");
  const cancelled = entities.filter((entity) => entity.status === "cancelled");

  if (entities.length === 0) {
    return <p>No entities extracted yet.</p>;
  }

  const grouped = groupBy(active, (entity) => entity.entityType);

  return (
    <div style={{ display: "grid", gap: "1rem" }}>
      {Object.entries(grouped).map(([entityType, rows]) => (
        <div key={entityType}>
          <h3 style={{ fontSize: "0.95rem", marginBottom: 8 }}>
            {entityType}{" "}
            <span style={{ color: "#666", fontWeight: 400 }}>
              ({rows.length} active)
            </span>
          </h3>
          <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {rows.map((entity) => (
              <li
                key={entity.id}
                style={{
                  borderTop: "1px solid #eee",
                  padding: "0.75rem 0",
                }}
              >
                <div
                  style={{
                    alignItems: "center",
                    display: "flex",
                    gap: 8,
                    justifyContent: "space-between",
                    marginBottom: 8,
                  }}
                >
                  <strong>{formatEntityPreview(entity.entityType, entity.data)}</strong>
                  <StatusBadge label="active" tone="good" />
                </div>
                <p style={{ color: "#666", fontSize: "0.8rem", marginBottom: 8 }}>
                  Updated {new Date(entity.updatedAt).toLocaleString()} · key{" "}
                  <code>{entity.dedupeKey}</code>
                </p>
                <EntityEditor entity={entity} roomId={roomId} />
              </li>
            ))}
          </ul>
        </div>
      ))}

      {cancelled.length > 0 ? (
        <div>
          <h3 style={{ fontSize: "0.95rem", marginBottom: 8 }}>
            Cancelled{" "}
            <span style={{ color: "#666", fontWeight: 400 }}>
              ({cancelled.length})
            </span>
          </h3>
          <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {cancelled.map((entity) => (
              <li
                key={entity.id}
                style={{
                  borderTop: "1px solid #eee",
                  color: "#666",
                  padding: "0.5rem 0",
                }}
              >
                <span style={{ textDecoration: "line-through" }}>
                  {formatEntityPreview(entity.entityType, entity.data)}
                </span>{" "}
                <StatusBadge label="cancelled" tone="neutral" />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function groupBy<T>(
  items: T[],
  keyFn: (item: T) => string
): Record<string, T[]> {
  const groups: Record<string, T[]> = {};
  for (const item of items) {
    const key = keyFn(item);
    const bucket = groups[key] ?? [];
    bucket.push(item);
    groups[key] = bucket;
  }
  return groups;
}
