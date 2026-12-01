import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/player-season/[athleteId]/route";
import { FINISHED_GAME_CACHE } from "@/lib/espn";
import { getSeasonAverages } from "@/lib/player/season";

const RAW = readFileSync(new URL("./fixtures/player/gamelog-3913176-2026.json", import.meta.url), "utf8");
const SECRET = "sk_live_SECRET_TOKEN_123";
const QUERY = "season=2026&type=2&before=401810062&date=2025-11-12T00%3A30Z";

const jsonResponse = (body, status = 200) => new Response(body, { status, headers: { "content-type": "application/json" } });
const call = (id, query = QUERY) => GET(new Request(`http://localhost/api/player-season/${id}?${query}`), { params: Promise.resolve({ athleteId: id }) });

let fetchMock;
beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("GET /api/player-season/[athleteId] (mocked fetch)", () => {
  it("fetches the ESPN game log with a 6 h revalidate and serves 200 with the finished-game cache", async () => {
    fetchMock.mockResolvedValue(jsonResponse(RAW));
    const res = await call("3913176");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/athletes/3913176/gamelog?season=2026");
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ next: { revalidate: 21600 } });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(FINISHED_GAME_CACHE["Cache-Control"]);
    expect(await res.json()).toMatchObject({ gp: 10, pts: 21, fgPct: 51, fullRegularSeason: false });
  });

  it("serves gp: 0 as 200 with the same cache", async () => {
    fetchMock.mockResolvedValue(jsonResponse(RAW));
    const res = await call("3913176", "season=2026&type=2&before=401809935&date=2025-10-22T23%3A30Z");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(FINISHED_GAME_CACHE["Cache-Control"]);
    expect(await res.json()).toEqual({ gp: 0, fullRegularSeason: false });
  });

  it("flags playoff games as full regular season", async () => {
    fetchMock.mockResolvedValue(jsonResponse(RAW));
    const res = await call("3913176", "season=2026&type=3&before=401869380&date=2026-04-29T23%3A30Z");
    expect(await res.json()).toMatchObject({ gp: 77, fullRegularSeason: true });
  });

  it("rejects invalid params with 400 no-store without fetching", async () => {
    const bad = [
      ["abc", QUERY],
      ["3913176", "type=2&before=401810062&date=2025-11-12"],
      ["3913176", "season=2026&type=1&before=401810062&date=2025-11-12"],
      ["3913176", "season=2026&type=2&date=2025-11-12"],
      ["3913176", "season=2026&type=2&before=401810062&date=nope"],
      ["3913176", "season=2026&type=2&before=401810062"],
    ];
    for (const [id, q] of bad) {
      const res = await call(id, q);
      expect(res.status).toBe(400);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect((await res.json()).error).toBe("invalid_params");
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("maps an ESPN 4xx to 404 no-store", async () => {
    fetchMock.mockResolvedValue(jsonResponse(`{"code":400,"message":"${SECRET}"}`, 400));
    const res = await call("3913176");
    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.text()).not.toContain(SECRET);
  });

  it("maps an ESPN 5xx, network error or bad JSON to 502 no-store", async () => {
    for (const make of [
      () => fetchMock.mockResolvedValue(jsonResponse(`{"message":"${SECRET}"}`, 503)),
      () => fetchMock.mockRejectedValue(new Error(SECRET)),
      () => fetchMock.mockResolvedValue(jsonResponse("<html>")),
      () => fetchMock.mockResolvedValue(jsonResponse("[]")),
    ]) {
      make();
      const res = await call("3913176");
      expect(res.status).toBe(502);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(await res.text()).not.toContain(SECRET);
    }
  });

  it("answers 504 no-store after the 5 s timeout", async () => {
    vi.useFakeTimers();
    fetchMock.mockReturnValue(new Promise(() => {}));
    const pending = call("3913176");
    await vi.advanceTimersByTimeAsync(4999);
    let settled = false;
    pending.then(() => { settled = true; });
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const res = await pending;
    expect(res.status).toBe(504);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("accepts an injected fetcher (service level)", async () => {
    const fetchGamelog = vi.fn().mockResolvedValue(null);
    const r = await getSeasonAverages({ athleteId: "1", season: "2026", type: "2", before: "2", date: "2025-11-12" }, { fetchGamelog });
    expect(fetchGamelog).toHaveBeenCalledWith("1", "2026");
    expect(r.status).toBe(404);
  });
});
