import { describe, expect, it } from "vitest";
import { mergeWaMessages, type WaMessage } from "@/hooks/useWaChat";

function reply(id: string, second: number): WaMessage {
  return {
    id,
    phone: "628123456789",
    role: "assistant",
    content: "Siap dibantu",
    created_at: new Date(Date.UTC(2026, 10, 29, 0, 0, second)).toISOString(),
    image_url: null,
  };
}

describe("mergeWaMessages", () => {
  it("combines a confirmed reply with the same message from realtime and polling", () => {
    const providerReply = reply("3EB012AB", 1);
    const realtime = reply("true_628123456789@c.us_3EB012AB", 2);
    const fromHistory = reply("true_628123456789@c.us_3EB012AB", 3);

    expect(mergeWaMessages(mergeWaMessages([providerReply], [realtime]), [fromHistory]))
      .toEqual([fromHistory]);
    expect(mergeWaMessages([providerReply], [realtime])).toEqual([realtime]);
  });

  it("keeps two replies with identical text when their provider IDs differ", () => {
    const first = reply("first", 1);
    const second = reply("second", 2);

    expect(mergeWaMessages([second], [first])).toEqual([first, second]);
  });

  it("keeps earlier messages when the provider only returns one recent message", () => {
    const earlier = reply("earlier", 1);
    const recent = reply("recent", 2);

    expect(mergeWaMessages([earlier], [recent])).toEqual([earlier, recent]);
  });
});
