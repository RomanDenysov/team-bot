export function DetailSection({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      style={{
        border: "1px solid #e0e0e0",
        borderRadius: 8,
        marginBottom: "1.25rem",
        padding: "1rem 1.25rem",
      }}
    >
      <h2 style={{ fontSize: "1.05rem", marginBottom: description ? 4 : 12 }}>
        {title}
      </h2>
      {description ? (
        <p style={{ color: "#666", fontSize: "0.9rem", marginBottom: 12 }}>
          {description}
        </p>
      ) : null}
      {children}
    </section>
  );
}

export function DetailGrid({
  items,
}: {
  items: Array<{ label: string; value: React.ReactNode }>;
}) {
  return (
    <dl
      style={{
        display: "grid",
        gap: "0.75rem 1.5rem",
        gridTemplateColumns: "repeat(auto-fit, minmax(12rem, 1fr))",
        margin: 0,
      }}
    >
      {items.map((item) => (
        <div key={item.label}>
          <dt style={{ color: "#666", fontSize: "0.8rem", marginBottom: 4 }}>
            {item.label}
          </dt>
          <dd style={{ fontSize: "0.95rem", margin: 0 }}>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
