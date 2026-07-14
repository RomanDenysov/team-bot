import { AppNav } from "../components/app-nav";
import { fetchJson } from "../../lib/api-server";
import { RoomEnabledToggle } from "./room-enabled-toggle";

interface RoomRow {
  botId: string;
  botUsername: string | null;
  chatTitle: string | null;
  createdAt: string;
  enabled: boolean;
  externalThreadId: string;
  id: string;
  lastActivityAt: string | null;
  messageCount: number;
  mode: string;
  updatedAt: string;
}

function formatDate(value: string | null) {
  if (!value) {
    return "—";
  }
  return new Date(value).toLocaleString();
}

export default async function RoomsPage() {
  let rooms: RoomRow[] = [];
  let error: string | null = null;

  try {
    const payload = await fetchJson<{ rooms: RoomRow[] }>("/api/rooms");
    rooms = payload.rooms;
  } catch {
    error = "Failed to load rooms";
  }

  return (
    <main style={{ margin: "2rem auto", maxWidth: "72rem", padding: "0 1rem" }}>
      <h1>Rooms</h1>
      <AppNav active="rooms" />

      {error ? <p style={{ color: "crimson" }}>{error}</p> : null}

      {rooms.length === 0 ? (
        <p>No rooms yet. Add a bot, then message it in Telegram.</p>
      ) : (
        <table style={{ borderCollapse: "collapse", width: "100%" }}>
          <thead>
            <tr>
              <th align="left" style={{ borderBottom: "1px solid #ccc", padding: "0.5rem" }}>
                Chat
              </th>
              <th align="left" style={{ borderBottom: "1px solid #ccc", padding: "0.5rem" }}>
                Bot
              </th>
              <th align="left" style={{ borderBottom: "1px solid #ccc", padding: "0.5rem" }}>
                Enabled
              </th>
              <th align="left" style={{ borderBottom: "1px solid #ccc", padding: "0.5rem" }}>
                Messages
              </th>
              <th align="left" style={{ borderBottom: "1px solid #ccc", padding: "0.5rem" }}>
                Last activity
              </th>
              <th align="left" style={{ borderBottom: "1px solid #ccc", padding: "0.5rem" }}>
                Mode
              </th>
            </tr>
          </thead>
          <tbody>
            {rooms.map((room) => (
              <tr key={room.id}>
                <td style={{ borderBottom: "1px solid #eee", padding: "0.5rem" }}>
                  {room.chatTitle ?? room.externalThreadId}
                </td>
                <td style={{ borderBottom: "1px solid #eee", padding: "0.5rem" }}>
                  {room.botUsername ? `@${room.botUsername}` : room.botId.slice(0, 8)}
                </td>
                <td style={{ borderBottom: "1px solid #eee", padding: "0.5rem" }}>
                  <RoomEnabledToggle enabled={room.enabled} roomId={room.id} />
                </td>
                <td style={{ borderBottom: "1px solid #eee", padding: "0.5rem" }}>
                  {room.messageCount}
                </td>
                <td style={{ borderBottom: "1px solid #eee", padding: "0.5rem" }}>
                  {formatDate(room.lastActivityAt ?? room.updatedAt)}
                </td>
                <td style={{ borderBottom: "1px solid #eee", padding: "0.5rem" }}>
                  {room.mode}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}
