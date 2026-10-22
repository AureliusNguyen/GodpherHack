import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FileCache } from "../../src/client/cache.js";
import { HubClient } from "../../src/client/hub-client.js";

const session = vi.hoisted(() => ({ token: "alice-token" }));
vi.mock("../../src/client/auth-client.js", () => ({ readStoredToken: () => session.token }));

describe("Hub-scoped retrieval caching", () => {
  let directory: string;
  beforeEach(async () => { directory = await mkdtemp(join(tmpdir(), "godpherhack-cache-")); });
  afterEach(async () => {
    vi.unstubAllGlobals();
    await rm(directory, { recursive: true, force: true });
  });

  it("never reuses retrieval across Hub hosts or signed-in sessions", async () => {
    let calls = 0;
    let revision = "instance-one:1";
    const request = vi.fn<typeof fetch>(async (url) => {
      if (String(url).endsWith("/health")) {
        return Response.json({ status: "ok", analyzerVersion: "1", indexGeneration: 1, indexRevision: revision });
      }
      calls++;
      return Response.json({ marker: `${url}:${session.token}:${revision}` });
    });
    vi.stubGlobal("fetch", request);
    const first = new HubClient("https://team-one.example/", new FileCache(directory));
    const second = new HubClient("https://team-two.example", new FileCache(directory));
    const input = { challenge: { name: "stack", description: "ROP", files: [], hints: [] }, topK: 5 };
    const alice = await first.analyze(input);
    expect(await first.analyze(input)).toEqual(alice);
    expect(calls).toBe(1);
    expect(await second.analyze(input)).not.toEqual(alice);
    session.token = "bob-token";
    const bob = await first.analyze(input);
    expect(bob).not.toEqual(alice);
    expect(calls).toBe(3);
    revision = "instance-two:1";
    expect(await first.analyze(input)).not.toEqual(bob);
    expect(calls).toBe(4);
    expect(request.mock.calls.at(-1)?.[1]?.headers).toMatchObject({ Authorization: "Bearer bob-token" });
  });
});
