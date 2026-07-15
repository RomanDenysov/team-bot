import { AppNav } from "../components/app-nav";
import { StatusBadge } from "../components/status-badge";
import { fetchJson } from "../../lib/api-server";
import { formatDate } from "../../lib/format";
import { AddBotForm } from "./add-bot-form";
import { BotRowActions } from "./bot-row-actions";

interface BotRow {
  createdAt: string;
  enabled: boolean;
  id: string;
  roomCount: number;
  tokenSuffix: string | null;
  username: string | null;
}

export default async function BotsPage() {
  const payload = await fetchJson<{ bots: BotRow[] }>("/api/bots");
  const bots = payload.bots;

  const enabledBots = bots.filter((bot) => bot.enabled).length;
  const totalRooms = bots.reduce((sum, bot) => sum + bot.roomCount, 0);

  return (
    <main style={{ margin: "2rem auto", maxWidth: "64rem", padding: "0 1rem" }}>
      <h1>Bots</h1>
      <AppNav active="bots" />
      <AddBotForm />

      {bots.length > 0 ? (
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "0.75rem",
            margin: "1rem 0 1.25rem",
          }}
        >
          <StatusBadge label={`${bots.length} bots`} tone="neutral" />
          <StatusBadge label={`${enabledBots} enabled`} tone="good" />
          <StatusBadge label={`${totalRooms} rooms`} tone="neutral" />
        </div>
      ) : null}

      {bots.length === 0 ? (
        <p>No bots yet. Paste a token from BotFather.</p>
      ) : (
        <table style={{ borderCollapse: "collapse", width: "100%" }}>
          <thead>
            <tr>
              <th align="left" style={thStyle}>
                Username
              </th>
              <th align="left" style={thStyle}>
                Status
              </th>
              <th align="left" style={thStyle}>
                Token
              </th>
              <th align="left" style={thStyle}>
                Rooms
              </th>
              <th align="left" style={thStyle}>
                Created
              </th>
              <th align="left" style={thStyle}>
                Actions
              </th>
            </tr>
          </thead>
          <tbody>
            {bots.map((bot) => (
              <tr key={bot.id}>
                <td style={tdStyle}>
                  <div style={{ fontWeight: 600 }}>
                    {bot.username ? `@${bot.username}` : "—"}
                  </div>
                  <div style={{ color: "#666", fontSize: "0.8rem" }}>
                    {bot.id.slice(0, 8)}…
                  </div>
                </td>
                <td style={tdStyle}>
                  <StatusBadge
                    label={bot.enabled ? "enabled" : "disabled"}
                    tone={bot.enabled ? "good" : "bad"}
                  />
                </td>
                <td style={tdStyle}>
                  {bot.tokenSuffix ? `••••${bot.tokenSuffix}` : "—"}
                </td>
                <td style={tdStyle}>{bot.roomCount}</td>
                <td style={tdStyle}>{formatDate(bot.createdAt)}</td>
                <td style={tdStyle}>
                  <BotRowActions botId={bot.id} enabled={bot.enabled} />
                </td>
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
