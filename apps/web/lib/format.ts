const SCHEMA_LABELS: Record<string, string> = {
  "shopping-list@1": "Shopping list",
  "project-notes@1": "Project notes",
  "bakery-order@1": "Bakery orders",
};

const LOG_STEP_LABELS: Record<string, string> = {
  classify: "Message classified",
  compaction_complete: "Compaction finished",
  dedup: "Duplicate check",
  extract: "Extraction",
  extract_review: "Extraction needs review",
  ignored: "Message ignored",
  index: "Indexed",
  llm: "LLM reply",
  manual_entity_patch: "Manual entity edit",
  persist: "Message saved",
  reconcile: "Entities reconciled",
  reply: "Bot reply sent",
  retrieve: "Context retrieved",
  review_retry: "Review retried",
  schedule_buffer: "Buffered for compaction",
  shadow_extract: "Shadow extraction",
};

export function formatDate(value: string | Date | null | undefined): string {
  if (!value) {
    return "—";
  }
  return new Date(value).toLocaleString();
}

export function formatSchemaId(schemaId: string): string {
  return SCHEMA_LABELS[schemaId] ?? schemaId;
}

export function formatLogStep(step: string): string {
  return LOG_STEP_LABELS[step] ?? step;
}

export function formatEntityPreview(
  entityType: string,
  data: Record<string, unknown>
): string {
  switch (entityType) {
    case "shopping-item": {
      const item = String(data.item ?? "item");
      const qty = data.qty;
      if (qty === undefined) {
        return item;
      }
      if (typeof qty === "number") {
        return `${item} × ${qty}`;
      }
      if (qty && typeof qty === "object" && "amount" in qty) {
        const amount = qty.amount;
        const unit = "unit" in qty && qty.unit ? ` ${qty.unit}` : "";
        return `${item} × ${String(amount)}${unit}`;
      }
      return item;
    }
    case "project-note":
      return String(data.title ?? "untitled");
    case "bakery_order":
      return `${String(data.product ?? "?")} × ${String(data.qty ?? "?")} @ ${String(data.store ?? "?")}`;
    default:
      return JSON.stringify(data);
  }
}

export function summarizeLogDetail(
  step: string,
  detail: Record<string, unknown> | null
): string {
  if (!detail) {
    return "";
  }

  if (step === "classify" && typeof detail.action === "string") {
    const command =
      typeof detail.command === "string" ? ` /${detail.command}` : "";
    return `${detail.action}${command}`;
  }

  if (step === "compaction_complete") {
    const parts = [
      typeof detail.draftCount === "number"
        ? `${detail.draftCount} drafts`
        : null,
      typeof detail.extractionOutcome === "string"
        ? detail.extractionOutcome
        : null,
      typeof detail.messageCount === "number"
        ? `${detail.messageCount} messages`
        : null,
    ].filter(Boolean);
    return parts.join(" · ");
  }

  if (step === "reconcile" && Array.isArray(detail.items)) {
    return `${detail.items.length} changes`;
  }

  if (step === "ignored" && typeof detail.reason === "string") {
    return detail.reason;
  }

  if (step === "persist" && typeof detail.text === "string") {
    const text = detail.text;
    return text.length > 80 ? `${text.slice(0, 80)}…` : text;
  }

  const serialized = JSON.stringify(detail);
  return serialized.length > 120 ? `${serialized.slice(0, 120)}…` : serialized;
}
