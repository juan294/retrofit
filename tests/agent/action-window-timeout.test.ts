import { expect, it, vi } from "vitest";
import { ActionBridgeClient, setActionWindowPrompt } from "../../public/runtime/action-transport.js";

it("closes a booking window opened after the 120-second handshake deadline without sending an action", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("window", new EventTarget());
  const opened = Promise.withResolvers<{ close: () => void }>();
  const close = vi.fn();
  setActionWindowPrompt(() => opened.promise);
  try {
    const client = new ActionBridgeClient("https://bakery.example/bridge/action-bridge.html", "Bakery");
    const connection = client.connect(true);
    await vi.advanceTimersByTimeAsync(119_999);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(vi.getTimerCount()).toBe(0);
    const refusal = expect(connection).rejects.toThrow("no action was sent");
    opened.resolve({ close });
    await refusal;
    expect(close).toHaveBeenCalledOnce();
    expect(client.port).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    setActionWindowPrompt(null);
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});
