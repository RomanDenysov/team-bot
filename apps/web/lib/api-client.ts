export async function apiFetch<T>(
  path: string,
  init?: RequestInit
): Promise<{ data?: T; error?: string; ok: boolean; status: number }> {
  const response = await fetch(path, {
    ...init,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...init?.headers,
    },
  });

  let body: Record<string, unknown> = {};
  try {
    body = (await response.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }

  if (!response.ok) {
    const message =
      typeof body.message === "string"
        ? body.message
        : typeof body.error === "string"
          ? body.error
          : `Request failed (${response.status})`;
    return { ok: false, status: response.status, error: message };
  }

  return { ok: true, status: response.status, data: body as T };
}
