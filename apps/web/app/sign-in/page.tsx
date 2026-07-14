"use client";

import Link from "next/link";
import { useState } from "react";
import { authClient } from "../../lib/auth-client";

export default function SignInPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    const result = await authClient.signIn.email({
      email,
      password,
    });

    if (result.error) {
      setError(result.error.message ?? "Sign in failed");
      return;
    }

    window.location.href = "/";
  }

  return (
    <main style={{ padding: "2rem", maxWidth: 420, margin: "0 auto" }}>
      <h1>Team Bot Dashboard</h1>
      <p>Sign in to manage rooms, entities, and review items.</p>
      <form onSubmit={onSubmit} style={{ display: "grid", gap: "0.75rem" }}>
        <label>
          Email
          <input
            onChange={(event) => setEmail(event.target.value)}
            required
            style={{ display: "block", width: "100%", marginTop: 4 }}
            type="email"
            value={email}
          />
        </label>
        <label>
          Password
          <input
            onChange={(event) => setPassword(event.target.value)}
            required
            style={{ display: "block", width: "100%", marginTop: 4 }}
            type="password"
            value={password}
          />
        </label>
        {error ? <p style={{ color: "crimson" }}>{error}</p> : null}
        <button type="submit">Sign in</button>
      </form>
      <p style={{ marginTop: "1rem" }}>
        No account yet? <Link href="/sign-up">Create one</Link>
      </p>
    </main>
  );
}
