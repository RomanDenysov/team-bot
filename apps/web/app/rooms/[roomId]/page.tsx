import Link from "next/link";
import { notFound } from "next/navigation";
import { ActivityLogList } from "../../components/activity-log-list";
import { AppNav } from "../../components/app-nav";
import { DetailGrid, DetailSection } from "../../components/detail-section";
import { EntityList } from "../../components/entity-list";
import { ReviewRetryButton } from "../../components/review-retry-button";
import { StatusBadge } from "../../components/status-badge";
import { RoomEnabledToggle } from "../room-enabled-toggle";
import { fetchJson } from "../../../lib/api-server";
import { formatDate, formatSchemaId } from "../../../lib/format";

interface RoomConfig {
  entitySchemas?: string[];
  extractionStakes?: string;
  requireConfirmation?: boolean;
  shadowMode?: boolean;
  taskTarget?: string;
  tokenBudget?: number | null;
}

interface RoomDetail {
  botId: string;
  chatTitle: string | null;
  config: RoomConfig;
  createdAt: string;
  enabled: boolean;
  externalThreadId: string;
  id: string;
  mode: string;
  source: string;
  updatedAt: string;
}

interface BotRow {
  enabled: boolean;
  id: string;
  username: string | null;
}

interface EntityRow {
  createdAt: string;
  data: Record<string, unknown>;
  dedupeKey: string;
  entityType: string;
  id: string;
  status: string;
  updatedAt: string;
}

interface LogRow {
  createdAt: string;
  detail: Record<string, unknown> | null;
  id: string;
  step: string;
}

interface ReviewRow {
  createdAt: string;
  entityType: string;
  id: string;
  rawResponse: string | null;
  status: string;
  transcript: string;
  validationErrors: unknown;
}

export default async function RoomDetailPage({
  params,
}: {
  params: Promise<{ roomId: string }>;
}) {
  const { roomId } = await params;

  const [roomPayload, entitiesPayload, logsPayload, reviewPayload, botsPayload] =
    await Promise.all([
      fetchJson<{ room: RoomDetail }>(`/api/rooms/${roomId}`),
      fetchJson<{ entities: EntityRow[] }>(`/api/rooms/${roomId}/entities`),
      fetchJson<{ logs: LogRow[] }>(`/api/rooms/${roomId}/logs`),
      fetchJson<{ items: ReviewRow[] }>(`/api/rooms/${roomId}/review`),
      fetchJson<{ bots: BotRow[] }>("/api/bots"),
    ]);

  const room = roomPayload.room;
  if (!room) {
    notFound();
  }

  const config = {
    entitySchemas: room.config?.entitySchemas ?? ["shopping-list@1"],
    extractionStakes: room.config?.extractionStakes ?? "low",
    requireConfirmation: room.config?.requireConfirmation ?? false,
    shadowMode: room.config?.shadowMode ?? false,
    taskTarget: room.config?.taskTarget ?? "internal",
    tokenBudget: room.config?.tokenBudget ?? null,
  };
  const bot = botsPayload.bots.find((row) => row.id === room.botId);
  const entities = entitiesPayload.entities;
  const activeCount = entities.filter((entity) => entity.status === "active").length;
  const pendingReview = reviewPayload.items.filter(
    (item) => item.status === "pending"
  );

  const title = room.chatTitle ?? room.externalThreadId;

  return (
    <main style={{ margin: "2rem auto", maxWidth: "72rem", padding: "0 1rem" }}>
      <p style={{ marginBottom: "0.75rem" }}>
        <Link href="/rooms" style={{ color: "#666", fontSize: "0.9rem" }}>
          ← Back to rooms
        </Link>
      </p>

      <div
        style={{
          alignItems: "flex-start",
          display: "flex",
          gap: "1rem",
          justifyContent: "space-between",
          marginBottom: "1.25rem",
        }}
      >
        <div>
          <h1 style={{ marginBottom: 6 }}>{title}</h1>
          <p style={{ color: "#666", fontSize: "0.9rem" }}>
            Room <code>{room.id}</code>
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <StatusBadge
            label={room.enabled ? "Processing on" : "Processing off"}
            tone={room.enabled ? "good" : "warn"}
          />
          <StatusBadge label={room.mode} tone="neutral" />
          <StatusBadge label={room.source} tone="neutral" />
        </div>
      </div>

      <AppNav active="rooms" />

      <DetailSection title="Overview">
        <DetailGrid
          items={[
            {
              label: "Bot",
              value: bot?.username ? `@${bot.username}` : room.botId.slice(0, 8),
            },
            {
              label: "Bot status",
              value: bot ? (
                <StatusBadge
                  label={bot.enabled ? "enabled" : "disabled"}
                  tone={bot.enabled ? "good" : "bad"}
                />
              ) : (
                "—"
              ),
            },
            {
              label: "Telegram chat ID",
              value: <code>{room.externalThreadId}</code>,
            },
            {
              label: "Room processing",
              value: <RoomEnabledToggle enabled={room.enabled} roomId={room.id} />,
            },
            {
              label: "Active entities",
              value: String(activeCount),
            },
            {
              label: "Pending review",
              value: String(pendingReview.length),
            },
            {
              label: "Created",
              value: formatDate(room.createdAt),
            },
            {
              label: "Updated",
              value: formatDate(room.updatedAt),
            },
          ]}
        />
      </DetailSection>

      <DetailSection
        description="Schemas control what the bot extracts from chat (shopping list, notes, orders)."
        title="Extraction config"
      >
        <DetailGrid
          items={[
            {
              label: "Entity schemas",
              value: (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {config.entitySchemas.map((schemaId) => (
                    <StatusBadge
                      key={schemaId}
                      label={formatSchemaId(schemaId)}
                      tone="neutral"
                    />
                  ))}
                </div>
              ),
            },
            {
              label: "Extraction stakes",
              value: config.extractionStakes,
            },
            {
              label: "Require confirmation",
              value: config.requireConfirmation ? "Yes" : "No",
            },
            {
              label: "Shadow mode",
              value: config.shadowMode ? "Yes (extract only)" : "No",
            },
            {
              label: "Task target",
              value: config.taskTarget,
            },
          ]}
        />
      </DetailSection>

      <DetailSection
        description="Structured state extracted from chat. Ambient messages are compacted in the background; /list in Telegram reads this data."
        title="Entities"
      >
        <EntityList entities={entities} roomId={room.id} />
      </DetailSection>

      {pendingReview.length > 0 ? (
        <DetailSection
          description="Failed or invalid LLM extractions waiting for manual retry."
          title="Review queue"
        >
          <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {pendingReview.map((item) => (
              <li
                key={item.id}
                style={{
                  borderTop: "1px solid #eee",
                  padding: "0.75rem 0",
                }}
              >
                <div style={{ marginBottom: 6 }}>
                  <strong>{item.entityType}</strong> ·{" "}
                  <StatusBadge label={item.status} tone="warn" />
                </div>
                <p style={{ fontSize: "0.9rem", marginBottom: 6 }}>
                  {item.transcript.length > 200
                    ? `${item.transcript.slice(0, 200)}…`
                    : item.transcript}
                </p>
                {item.validationErrors ? (
                  <pre
                    style={{
                      background: "#f8f8f8",
                      fontSize: "0.8rem",
                      overflowX: "auto",
                      padding: "0.5rem",
                    }}
                  >
                    {JSON.stringify(item.validationErrors, null, 2)}
                  </pre>
                ) : null}
                <div style={{ marginTop: 8 }}>
                  <ReviewRetryButton reviewId={item.id} roomId={room.id} />
                </div>
              </li>
            ))}
          </ul>
        </DetailSection>
      ) : null}

      <DetailSection
        description="Recent pipeline steps: buffering, compaction, extraction, reconcile, and commands."
        title="Activity log"
      >
        <ActivityLogList logs={logsPayload.logs} />
      </DetailSection>
    </main>
  );
}
