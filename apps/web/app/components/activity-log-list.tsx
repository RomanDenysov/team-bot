import {
  formatDate,
  formatLogStep,
  summarizeLogDetail,
} from "../../lib/format";

interface LogRow {
  createdAt: string;
  detail: Record<string, unknown> | null;
  id: string;
  step: string;
}

export function ActivityLogList({ logs }: { logs: LogRow[] }) {
  if (logs.length === 0) {
    return <p>No pipeline activity logged yet.</p>;
  }

  return (
    <table style={{ borderCollapse: "collapse", width: "100%" }}>
      <thead>
        <tr>
          <th align="left" style={thStyle}>
            Time
          </th>
          <th align="left" style={thStyle}>
            Step
          </th>
          <th align="left" style={thStyle}>
            Detail
          </th>
        </tr>
      </thead>
      <tbody>
        {logs.map((log) => (
          <tr key={log.id}>
            <td style={tdStyle}>{formatDate(log.createdAt)}</td>
            <td style={tdStyle}>
              <code>{formatLogStep(log.step)}</code>
            </td>
            <td style={tdStyle}>
              {summarizeLogDetail(log.step, log.detail) || "—"}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const thStyle = {
  borderBottom: "1px solid #ccc",
  fontSize: "0.85rem",
  padding: "0.5rem",
};

const tdStyle = {
  borderBottom: "1px solid #eee",
  fontSize: "0.9rem",
  padding: "0.5rem",
  verticalAlign: "top" as const,
};
