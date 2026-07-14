import { AppNav } from "../components/app-nav";
import { AddBotForm } from "./add-bot-form";
import { BotRowActions } from "./bot-row-actions";
import { fetchJson } from "../../lib/api-server";

interface BotRow {
  createdAt: string;
  enabled: boolean;
  id: string;
  roomCount: number;
  tokenSuffix: string | null;
  username: string | null;
}

function formatDate(value: string) {
  return new Date(value).toLocaleString();
}

export default async function BotsPage() {
  let bots: BotRow[] = [];
  let error: string | null = null;

  try {
    const payload = await fetchJson<{ bots: BotRow[] }>("/api/bots");
    bots = payload.bots;
  } catch {
    error = "Failed to load bots";
  }

  return (
    <main style={{ margin: "2rem auto", maxWidth: "56rem", padding: "0 1rem" }}>
      <h1>Bots</h1>
      <AppNav active="bots" />
      <AddBotForm />

      {error ? <p style={{ color: "crimson" }}>{error}</p> : null}

      {bots.length === 0 ? (
        <p>No bots yet. Paste a token from BotFather.</p>
      ) : (
        <table style={{ borderCollapse: "collapse", width: "100%" }}>
          <thead>
            <tr>
              <th align="left" style={{ borderBottom: "1px solid #ccc", padding: "0.5rem" }}>
                Username
              </th>
              <th align="left" style={{ borderBottom: "1px solid #ccc", padding: "0.5rem" }}>
                Token
              </th>
              <th align="left" style={{ borderBottom: "1px solid #ccc", padding: "0.5rem" }}>
                Rooms
              </th>
              <th align="left" style={{ borderBottom: "1px solid #ccc", padding: "0.5rem" }}>
                Created
              </th>
              <th align="left" style={{ borderBottom: "1px solid #ccc", padding: "0.5rem" }}>
                Actions
              </th>
            </tr>
          </thead>
          <tbody>
            {bots.map((bot) => (
              <tr key={bot.id}>
                <td style={{ borderBottom: "1px solid #eee", padding: "0.5rem" }}>
                  {bot.username ? `@${bot.username}` : "—"}
                </td>
                <td style={{ borderBottom: "1px solid #eee", padding: "0.5rem" }}>
                  {bot.tokenSuffix ? `••••${bot.tokenSuffix}` : "—"}
                </td>
                <td style={{ borderBottom: "1px solid #eee", padding: "0.5rem" }}>
                  {bot.roomCount}
                </td>
                <td style={{ borderBottom: "1px solid #eee", padding: "0.5rem" }}>
                  {formatDate(bot.createdAt)}
                </td>
                <td style={{ borderBottom: "1px solid #eee", padding: "0.5rem" }}>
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
