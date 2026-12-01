import sharp from "sharp";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/headshot/[athleteId]/route";
import { HEADSHOT_WIDTHS, headshotSrc, headshotWidth, HERO_HEADSHOT_WIDTH } from "@/components/player/headshotSrc";
import { smallHeadshot } from "@/components/player/Avatar";
import { getHeadshot, HEADSHOT_CACHE, HEADSHOT_NOT_FOUND_CACHE, parseHeadshotParams } from "@/lib/player/headshot";

const ESPN = "https://a.espncdn.com/i/headshots/nba/players/full/3913176.png";

// A small transparent PNG with the headshot's 1040×760 aspect ratio.
let PNG;
beforeAll(async () => {
  PNG = await sharp({ create: { width: 1040, height: 760, channels: 4, background: { r: 200, g: 30, b: 30, alpha: 0.5 } } })
    .png()
    .toBuffer();
});

const pngResponse = (status = 200, body = PNG) => new Response(status === 200 ? new Uint8Array(body) : "nope", { status, headers: { "content-type": "image/png" } });
const call = (id, query = "w=860") => GET(new Request(`http://localhost/api/headshot/${id}?${query}`), { params: Promise.resolve({ athleteId: id }) });

let fetchMock;
beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("parseHeadshotParams", () => {
  it("accepts a numeric ESPN id and an allowed width", () => {
    expect(parseHeadshotParams({ athleteId: "3913176", w: "860" })).toEqual({ athleteId: "3913176", width: 860 });
    for (const w of HEADSHOT_WIDTHS) expect(parseHeadshotParams({ athleteId: "1", w: String(w) })?.width).toBe(w);
  });

  it.each([
    ["abc", "96"],
    ["12a", "96"],
    ["", "96"],
    ["1234567890123", "96"],
    ["../etc", "96"],
    [undefined, "96"],
  ])("rejects athlete id %j", (athleteId, w) => {
    expect(parseHeadshotParams({ athleteId, w })).toBeNull();
  });

  it.each([null, "", "100", "0", "-96", "96.0", "1e3", "860px", " 96", "9999"])("rejects width %j", (w) => {
    expect(parseHeadshotParams({ athleteId: "3913176", w })).toBeNull();
  });
});

describe("GET /api/headshot/[athleteId] (mocked fetch)", () => {
  it.each(HEADSHOT_WIDTHS)("fetches only the fixed ESPN URL and serves WebP at w=%i", async (w) => {
    fetchMock.mockResolvedValue(pngResponse());
    const res = await call("3913176", `w=${w}`);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(ESPN);
    expect(fetchMock.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/webp");
    expect(res.headers.get("cache-control")).toBe(HEADSHOT_CACHE);
    expect(HEADSHOT_CACHE).toBe("public, max-age=604800, s-maxage=2592000, stale-while-revalidate=2592000");

    const buf = Buffer.from(await res.arrayBuffer());
    expect(res.headers.get("content-length")).toBe(String(buf.length));
    const meta = await sharp(buf).metadata();
    expect(meta.format).toBe("webp");
    expect(meta.width).toBe(w);
    expect(meta.height).toBe(Math.round((w * 760) / 1040));
    expect(meta.hasAlpha).toBe(true);
  });

  it("never upscales a smaller source", async () => {
    const small = await sharp({ create: { width: 100, height: 73, channels: 4, background: "#0000" } }).png().toBuffer();
    fetchMock.mockResolvedValue(pngResponse(200, small));
    const res = await call("3913176", "w=860");
    expect((await sharp(Buffer.from(await res.arrayBuffer())).metadata()).width).toBe(100);
  });

  it("ignores any url-like query and only fetches the id's headshot", async () => {
    fetchMock.mockResolvedValue(pngResponse());
    await call("42", "w=96&url=https%3A%2F%2Fevil.example%2Fx.png&src=https://evil.example");
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual(["https://a.espncdn.com/i/headshots/nba/players/full/42.png"]);
  });

  it.each([
    ["abc", "w=96"],
    ["3913176", "w=100"],
    ["3913176", ""],
    ["https%3A%2F%2Fevil.example", "w=96"],
  ])("bad params (%s, %s) → 400 no-store without fetching", async (id, query) => {
    const res = await call(id, query);
    expect(res.status).toBe(400);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toMatchObject({ error: "invalid_params" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("ESPN 404 → 404 with a short public cache", async () => {
    fetchMock.mockResolvedValue(pngResponse(404));
    const res = await call("3913176");
    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe(HEADSHOT_NOT_FOUND_CACHE);
    expect(HEADSHOT_NOT_FOUND_CACHE).toMatch(/^public, .*s-maxage=3600/);
    expect(await res.json()).toMatchObject({ error: "not_found" });
  });

  it.each([500, 503])("ESPN %i → 502 no-store", async (status) => {
    fetchMock.mockResolvedValue(pngResponse(status));
    const res = await call("3913176");
    expect(res.status).toBe(502);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("network error → 502 no-store", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    const res = await call("3913176");
    expect(res.status).toBe(502);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("a non-image body → 502 no-store", async () => {
    fetchMock.mockResolvedValue(pngResponse(200, Buffer.from("<html>not a png</html>")));
    const res = await call("3913176");
    expect(res.status).toBe(502);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("an oversized content-length → 502 without reading the body", async () => {
    fetchMock.mockResolvedValue(new Response("x", { status: 200, headers: { "content-length": String(50 * 1024 * 1024) } }));
    const res = await call("3913176");
    expect(res.status).toBe(502);
  });
});

describe("getHeadshot timeout", () => {
  it("aborts a slow upstream → 504 no-store", async () => {
    const fetchImpl = vi.fn(
      (_url, { signal }) =>
        new Promise((_, reject) => {
          signal.addEventListener("abort", () => reject(signal.reason));
        })
    );
    const out = await getHeadshot({ athleteId: "3913176", w: "96" }, { fetchImpl, timeoutMs: 20 });
    expect(out.status).toBe(504);
    expect(out.headers["Cache-Control"]).toBe("no-store");
    expect(out.body).toMatchObject({ error: "upstream_timeout" });
  });

  it("uses a 5 s timeout by default", async () => {
    const spy = vi.spyOn(AbortSignal, "timeout");
    fetchMock.mockResolvedValue(pngResponse());
    await call("3913176", "w=96");
    expect(spy).toHaveBeenCalledWith(5000);
  });
});

describe("headshot URL helper", () => {
  it("maps an ESPN headshot URL or an id to the route", () => {
    expect(headshotSrc(ESPN, 860)).toBe("/api/headshot/3913176?w=860");
    expect(headshotSrc("3913176", 96)).toBe("/api/headshot/3913176?w=96");
    expect(headshotSrc(3913176, 192)).toBe("/api/headshot/3913176?w=192");
  });

  it("the hero and the box-score preload use the same URL", () => {
    expect(headshotSrc(ESPN, HERO_HEADSHOT_WIDTH)).toBe(headshotSrc("3913176", HERO_HEADSHOT_WIDTH));
    expect(HERO_HEADSHOT_WIDTH).toBe(860);
  });

  it("leaves other URLs alone and gives null for nothing", () => {
    expect(headshotSrc("https://example.com/a.png", 96)).toBe("https://example.com/a.png");
    expect(headshotSrc("https://a.espncdn.com/i/headshots/nba/players/full/3913176.png?x=1", 96)).toBe(
      "https://a.espncdn.com/i/headshots/nba/players/full/3913176.png?x=1"
    );
    expect(headshotSrc(null, 96)).toBeNull();
    expect(headshotSrc("", 96)).toBeNull();
  });

  it("falls back to the hero width for a width the route would reject", () => {
    expect(headshotSrc("1", 500)).toBe("/api/headshot/1?w=860");
  });

  it("picks the smallest allowed width ≥ 2× the CSS size", () => {
    expect(headshotWidth(32)).toBe(96);
    expect(headshotWidth(48)).toBe(96);
    expect(headshotWidth(49)).toBe(192);
    expect(headshotWidth(56)).toBe(192);
    expect(headshotWidth(96)).toBe(192);
    expect(headshotWidth(200)).toBe(860);
    expect(headshotWidth(1000)).toBe(860);
    expect(smallHeadshot(ESPN, 32)).toBe("/api/headshot/3913176?w=96");
    expect(smallHeadshot(ESPN, 56)).toBe("/api/headshot/3913176?w=192");
  });
});
