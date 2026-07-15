import Link from "next/link";
import { AppNav } from "../components/app-nav";
import { StatusBadge } from "../components/status-badge";
import { fetchJson } from "../../lib/api-server";
import { formatDate, formatSchemaId } from "../../lib/format";
import { RoomEnabledToggle } from "./room-enabled-toggle";

interface RoomRow {
  botId: string;
  botUsername: string | null;
  chatTitle: string | null;
  createdAt: string;
  enabled: boolean;
  entitySchemas: string[];
  externalThreadId: string;
  id: string;
  lastActivityAt: string | null;
  messageCount: number;
  mode: string;
  source: string;
  updatedAt: string;
}

export default async function RoomsPage() {
  const payload = await fetchJson<{ rooms: RoomRow[] }>("/api/rooms");
  const rooms = payload.rooms;

  const activeRooms = rooms.filter((room) => room.enabled).length;
  const totalMessages = rooms.reduce((sum, room) => sum + room.messageCount, 0);

  return (
    <main style={{ margin: "2rem auto", maxWidth: "80rem", padding: "0 1rem" }}>
      <h1>Rooms</h1>
      <AppNav active="rooms" />

      {rooms.length > 0 ? (
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "0.75rem",
            marginBottom: "1.25rem",
          }}
        >
          <StatusBadge label={`${rooms.length} rooms`} tone="neutral" />
          <StatusBadge label={`${activeRooms} processing`} tone="good" />
          <StatusBadge label={`${totalMessages} messages`} tone="neutral" />
        </div>
      ) : null}

      {rooms.length === 0 ? (
        <p>No rooms yet. Add a bot, then message it in Telegram.</p>
      ) : (
        <table style={{ borderCollapse: "collapse", width: "100%" }}>
          <thead>
            <tr>
              <th align="left" style={thStyle}>
                Chat
              </th>
              <th align="left" style={thStyle}>
                Bot
              </th>
              <th align="left" style={thStyle}>
                Source
              </th>
              <th align="left" style={thStyle}>
                Schemas
              </th>
              <th align="left" style={thStyle}>
                Status
              </th>
              <th align="left" style={thStyle}>
                Messages
              </th>
              <th align="left" style={thStyle}>
                Last activity
              </th>
              <th align="left" style={thStyle}>
                Mode
              </th>
            </tr>
          </thead>
          <tbody>
            {rooms.map((room) => (
              <tr key={room.id}>
                <td style={tdStyle}>
                  <Link
                    href={`/rooms/${room.id}`}
                    style={{ fontWeight: 600, textDecoration: "underline" }}
                  >
                    {room.chatTitle ?? room.externalThreadId}
                  </Link>
                  <div style={{ color: "#666", fontSize: "0.8rem" }}>
                    {room.id.slice(0, 8)}…
                  </div>
                </td>
                <td style={tdStyle}>
                  {room.botUsername ? `@${room.botUsername}` : room.botId.slice(0, 8)}
                </td>
                <td style={tdStyle}>{room.source}</td>
                <td style={tdStyle}>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                    {room.entitySchemas.map((schemaId) => (
                      <StatusBadge
                        key={schemaId}
                        label={formatSchemaId(schemaId)}
                        tone="neutral"
                      />
                    ))}
                  </div>
                </td>
                <td style={tdStyle}>
                  <RoomEnabledToggle enabled={room.enabled} roomId={room.id} />
                </td>
                <td style={tdStyle}>{room.messageCount}</td>
                <td style={tdStyle}>
                  {formatDate(room.lastActivityAt ?? room.updatedAt)}
                </td>
                <td style={tdStyle}>{room.mode}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}

const thStyle = {
  borderBottom: "1px solid #ccc",
  padding: "0.5rem",
};

const tdStyle = {
  borderBottom: "1px solid #eee",
  padding: "0.5rem",
  verticalAlign: "top" as const,
};
