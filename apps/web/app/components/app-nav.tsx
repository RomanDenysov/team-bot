import Link from "next/link";

export function AppNav({ active }: { active: "bots" | "rooms" }) {
  const linkStyle = (isActive: boolean) => ({
    fontWeight: isActive ? 600 : 400,
    marginRight: "1rem",
    textDecoration: isActive ? "underline" : "none",
  });

  return (
    <nav style={{ marginBottom: "1.5rem" }}>
      <Link href="/bots" style={linkStyle(active === "bots")}>
        Bots
      </Link>
      <Link href="/rooms" style={linkStyle(active === "rooms")}>
        Rooms
      </Link>
    </nav>
  );
}
