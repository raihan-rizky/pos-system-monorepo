type RecordValue = Record<string, unknown>;

function asRecord(value: unknown): RecordValue | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as RecordValue)
    : null;
}

function asMessageId(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function getMessageIdFromPayload(payload: unknown): string | null {
  const message = asRecord(payload);
  if (!message) return asMessageId(payload);

  const rawId = asMessageId(message.id);
  if (rawId) return rawId;

  const serializedId = asMessageId(asRecord(message.id)?._serialized);
  if (serializedId) return serializedId;

  return asMessageId(asRecord(message.key)?.id);
}

export function getWahaMessageId(payload: unknown): string | null {
  return (
    getMessageIdFromPayload(payload) ??
    getMessageIdFromPayload(asRecord(payload)?._data)
  );
}

const FULL_WAHA_MESSAGE_ID =
  /^(?:true|false)_[^_]+@(?:c\.us|s\.whatsapp\.net|g\.us|lid)_([A-Za-z0-9-]+)(?:_[^_]+@(?:c\.us|s\.whatsapp\.net|lid))?$/;

export function getWahaMessageKey(id: string): string {
  return FULL_WAHA_MESSAGE_ID.exec(id)?.[1] ?? id;
}
