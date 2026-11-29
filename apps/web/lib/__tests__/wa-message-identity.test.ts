import { describe, expect, it } from "vitest";

async function loadIdentity() {
  return import("../wa-message-identity").catch(() => null);
}

describe("WAHA message identity", () => {
  it("reads provider IDs from supported message payload shapes", async () => {
    const identity = await loadIdentity();

    expect(identity?.getWahaMessageId({ id: "wa-42" })).toBe("wa-42");
    expect(identity?.getWahaMessageId({ id: { _serialized: "wa-42" } })).toBe("wa-42");
    expect(identity?.getWahaMessageId({ key: { id: "wa-42" } })).toBe("wa-42");
    expect(identity?.getWahaMessageId({ _data: { id: { _serialized: "wa-42" } } })).toBe(
      "wa-42",
    );
    expect(identity?.getWahaMessageId({ _data: { key: { id: "wa-42" } } })).toBe(
      "wa-42",
    );
  });

  it("returns null when a payload has no usable provider ID", async () => {
    const identity = await loadIdentity();

    expect(identity?.getWahaMessageId(null)).toBeNull();
    expect(identity?.getWahaMessageId({})).toBeNull();
    expect(identity?.getWahaMessageId({ id: 42, _data: { key: { id: false } } })).toBeNull();
    expect(identity?.getWahaMessageId({ id: { _serialized: " " } })).toBeNull();
  });

  it("uses the raw message key for plain and full WAHA IDs in one chat", async () => {
    const identity = await loadIdentity();

    expect(identity?.getWahaMessageKey("ABC123")).toBe("ABC123");
    expect(identity?.getWahaMessageKey("true_628123456789@c.us_ABC123")).toBe("ABC123");
    expect(
      identity?.getWahaMessageKey(
        "false_628123456789@c.us_ABC123_628987654321@c.us",
      ),
    ).toBe("ABC123");
  });

  it("canonicalizes full IDs for supported WAHA chat JIDs and group participants", async () => {
    const identity = await loadIdentity();
    const fullIds = [
      "true_628123456789@c.us_ABC123",
      "false_628123456789@s.whatsapp.net_ABC123",
      "true_628123456789@lid_ABC123",
      "true_120363012345678901@g.us_ABC123_628123456789@c.us",
      "false_120363012345678901@g.us_ABC123_628123456789@lid",
    ];

    for (const id of fullIds) {
      expect(identity?.getWahaMessageKey(id)).toBe("ABC123");
    }
  });

  it("leaves malformed IDs unchanged and preserves full IDs for media lookup", async () => {
    const identity = await loadIdentity();
    const malformed = "true_not-a-chat_ABC123";
    const fullId = "false_628123456789@c.us_ABC123_628987654321@c.us";

    expect(identity?.getWahaMessageKey(malformed)).toBe(malformed);
    expect(identity?.getWahaMessageId({ id: fullId })).toBe(fullId);
  });
});
