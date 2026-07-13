import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { EntityEditor } from "./components/entity-editor";
import { ReviewRetryButton } from "./components/review-retry-button";

interface RoomRow {
  config: Record<string, unknown>;
  externalThreadId: string;
  id: string;
  mode: string;
  source: string;
}

interface EntityRow {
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
  status: string;
  validationErrors: Record<string, unknown>[];
}

interface ThreadRow {
  id: string;
  messageIds: string[];
  rootMessageId: string;
  updatedAt: string;
}

interface ChunkRow {
  chunkIndex: number;
  conversationThreadId: string;
  id: string;
  text: string;
}

async function fetchJson<T>(path: string): Promise<T> {
  const cookieStore = await cookies();
  const cookieHeader = cookieStore
    .getAll()
    .map((cookie) => `${cookie.name}=${cookie.value}`)
    .join("; ");

  const response = await fetch(`http://localhost:3000${path}`, {
    cache: "no-store",
    headers: cookieHeader ? { cookie: cookieHeader } : undefined,
  });

  if (response.status === 401) {
    redirect("/sign-in");
  }

  if (!response.ok) {
    throw new Error(`API ${response.status}`);
  }

  return response.json() as Promise<T>;
}

export default async function DashboardPage() {
  let rooms: RoomRow[] = [];
  let error: string | null = null;

  try {
    const payload = await fetchJson<{ rooms: RoomRow[] }>("/api/rooms");
    rooms = payload.rooms;
  } catch (err) {
    error = err instanceof Error ? err.message : "Failed to load rooms";
  }

  const roomDetails = await Promise.all(
    rooms.map(async (room) => {
      try {
        const [
          entitiesPayload,
          logsPayload,
          reviewPayload,
          threadsPayload,
          shadowPayload,
        ] = await Promise.all([
          fetchJson<{ entities: EntityRow[] }>(
            `/api/rooms/${room.id}/entities`
          ),
          fetchJson<{ logs: LogRow[] }>(`/api/rooms/${room.id}/logs`),
          fetchJson<{ items: ReviewRow[] }>(`/api/rooms/${room.id}/review`),
          fetchJson<{ threads: ThreadRow[]; chunks: ChunkRow[] }>(
            `/api/rooms/${room.id}/threads`
          ),
          fetchJson<{ metrics: Record<string, unknown> }>(
            `/api/rooms/${room.id}/bakery/shadow-metrics`
          ).catch(() => ({ metrics: null })),
        ]);

        return {
          room,
          entities: entitiesPayload.entities,
          logs: logsPayload.logs.slice(0, 20),
          review: reviewPayload.items,
          threads: threadsPayload.threads,
          chunks: threadsPayload.chunks,
          shadowMetrics: shadowPayload.metrics,
        };
      } catch {
        return {
          room,
          entities: [],
          logs: [],
          review: [],
          threads: [],
          chunks: [],
          shadowMetrics: null,
        };
      }
    })
  );

  return (
    <main style={{ padding: "2rem", fontFamily: "var(--font-geist-sans)" }}>
      <h1>Team Bot Dashboard</h1>
      <p>
        <a href="/sign-in">Sign in</a>
      </p>

      {error ? <p style={{ color: "crimson" }}>{error}</p> : null}

      {roomDetails.length === 0 ? (
        <p>No rooms yet. Connect Telegram and send a message.</p>
      ) : (
        roomDetails.map(
          ({
            room,
            entities,
            logs,
            review,
            threads,
            chunks,
            shadowMetrics,
          }) => (
            <section
              key={room.id}
              style={{
                border: "1px solid #ddd",
                borderRadius: 8,
                padding: "1rem",
                marginTop: "1rem",
              }}
            >
              <h2>
                Room {room.externalThreadId} ({room.source})
              </h2>
              <p>Mode: {room.mode}</p>

              {shadowMetrics ? (
                <>
                  <h3>Bakery shadow metrics</h3>
                  <pre>{JSON.stringify(shadowMetrics, null, 2)}</pre>
                </>
              ) : null}

              <h3>Entities</h3>
              {entities.length === 0 ? (
                <p>No entities.</p>
              ) : (
                entities.map((entity) => (
                  <EntityEditor
                    entity={entity}
                    key={entity.id}
                    roomId={room.id}
                  />
                ))
              )}

              <h3>Review queue</h3>
              {review.length === 0 ? (
                <p>No review items.</p>
              ) : (
                <ul>
                  {review.map((item) => (
                    <li key={item.id}>
                      {item.entityType} — {item.status} —{" "}
                      {new Date(item.createdAt).toLocaleString()}{" "}
                      <ReviewRetryButton reviewId={item.id} roomId={room.id} />
                    </li>
                  ))}
                </ul>
              )}

              <h3>Threads / chunks</h3>
              {threads.length === 0 ? (
                <p>No threads indexed yet.</p>
              ) : (
                <ul>
                  {threads.map((thread) => (
                    <li key={thread.id}>
                      Thread {thread.rootMessageId} ({thread.messageIds.length}{" "}
                      messages)
                      <ul>
                        {chunks
                          .filter(
                            (chunk) => chunk.conversationThreadId === thread.id
                          )
                          .map((chunk) => (
                            <li key={chunk.id}>
                              #{chunk.chunkIndex}: {chunk.text.slice(0, 120)}
                            </li>
                          ))}
                      </ul>
                    </li>
                  ))}
                </ul>
              )}

              <h3>Recent actions</h3>
              {logs.length === 0 ? (
                <p>No logs.</p>
              ) : (
                <ul>
                  {logs.map((log) => (
                    <li key={log.id}>
                      {new Date(log.createdAt).toLocaleString()} — {log.step}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )
        )
      )}
    </main>
  );
}
