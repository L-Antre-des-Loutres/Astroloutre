import {test} from "node:test";
import assert from "node:assert/strict";
import {fetchCapeDataUrl, fetchSkinDataUrl, MAX_SKIN_BYTES} from "./skinTexture.ts";

function png(width: number, height: number, extraBytes = 0): Uint8Array {
    const bytes = new Uint8Array(24 + extraBytes);
    bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    bytes.set([0x00, 0x00, 0x00, 0x0d], 8);
    bytes.set([0x49, 0x48, 0x44, 0x52], 12);
    const view = new DataView(bytes.buffer);
    view.setUint32(16, width);
    view.setUint32(20, height);
    return bytes;
}

function fakeFetch(response: { status: number; body: Uint8Array } | Error) {
    const calls: string[] = [];
    const inits: (RequestInit | undefined)[] = [];
    const fetcher = (async (url: string | URL | Request, init?: RequestInit) => {
        calls.push(String(url));
        inits.push(init);
        if (response instanceof Error) throw response;
        return new Response(response.body as BodyInit, {status: response.status});
    }) as typeof fetch;
    return {fetcher, calls, inits};
}

const player = {id: "p1", collectionId: "col", skin: "skin_x.png", playername: "Steve"};

test("returns_data_url_for_texture", async (t) => {
    t.mock.method(console, "warn", () => {});
    const {fetcher, calls} = fakeFetch({status: 200, body: png(64, 64)});
    const result = await fetchSkinDataUrl(player, fetcher);
    assert.ok(result?.startsWith("data:image/png;base64,"));
    assert.equal(calls[0], "https://pocketbase.antredesloutres.fr/api/files/col/p1/skin_x.png");
});

test("accepts_legacy_texture", async (t) => {
    t.mock.method(console, "warn", () => {});
    const {fetcher} = fakeFetch({status: 200, body: png(64, 32)});
    assert.notEqual(await fetchSkinDataUrl(player, fetcher), null);
});

test("returns_null_without_skin", async (t) => {
    t.mock.method(console, "warn", () => {});
    const {fetcher, calls} = fakeFetch({status: 200, body: png(64, 64)});
    assert.equal(await fetchSkinDataUrl({...player, skin: ""}, fetcher), null);
    assert.equal(calls.length, 0);
});

test("returns_null_on_http_error", async (t) => {
    t.mock.method(console, "warn", () => {});
    const {fetcher} = fakeFetch({status: 404, body: new Uint8Array()});
    assert.equal(await fetchSkinDataUrl(player, fetcher), null);
});

test("returns_null_when_fetch_throws", async (t) => {
    t.mock.method(console, "warn", () => {});
    const {fetcher} = fakeFetch(new Error("network"));
    assert.equal(await fetchSkinDataUrl(player, fetcher), null);
});

test("rejects_non_png", async (t) => {
    t.mock.method(console, "warn", () => {});
    const {fetcher} = fakeFetch({status: 200, body: new TextEncoder().encode("<html>")});
    assert.equal(await fetchSkinDataUrl(player, fetcher), null);
});

test("rejects_non_texture_dimensions", async (t) => {
    t.mock.method(console, "warn", () => {});
    const {fetcher} = fakeFetch({status: 200, body: png(128, 256)});
    assert.equal(await fetchSkinDataUrl(player, fetcher), null);
});

test("rejects_oversized_file", async (t) => {
    t.mock.method(console, "warn", () => {});
    const {fetcher} = fakeFetch({status: 200, body: png(64, 64, MAX_SKIN_BYTES)});
    assert.equal(await fetchSkinDataUrl(player, fetcher), null);
});

test("passes_abort_signal", async (t) => {
    t.mock.method(console, "warn", () => {});
    const {fetcher, inits} = fakeFetch({status: 200, body: png(64, 64)});
    await fetchSkinDataUrl(player, fetcher);
    assert.ok(inits[0]?.signal instanceof AbortSignal);
});

const UUID = "01234567-89ab-cdef-0123-456789abcdef";
const PROFILE_URL = "https://sessionserver.mojang.com/session/minecraft/profile/0123456789abcdef0123456789abcdef";
const capePlayer = {id: "p1", account_id: UUID, playername: "Steve"};

function profile(textures: object): Response {
    const value = Buffer.from(JSON.stringify({textures})).toString("base64");
    return Response.json({properties: [{name: "textures", value}]});
}

// Répond selon l'URL demandée ; toute URL non prévue fait échouer l'appel
function routedFetch(routes: Record<string, () => Response>) {
    const calls: string[] = [];
    const fetcher = (async (url: string | URL | Request) => {
        calls.push(String(url));
        const route = routes[String(url)];
        if (!route) throw new Error(`URL inattendue ${url}`);
        return route();
    }) as typeof fetch;
    return {fetcher, calls};
}

test("cape_returns_data_url_over_https", async () => {
    const {fetcher, calls} = routedFetch({
        [PROFILE_URL]: () => profile({CAPE: {url: "http://textures.minecraft.net/texture/abc"}}),
        "https://textures.minecraft.net/texture/abc": () => new Response(png(64, 32) as BodyInit),
    });
    const result = await fetchCapeDataUrl(capePlayer, fetcher);
    assert.ok(result?.startsWith("data:image/png;base64,"));
    assert.equal(calls.length, 2);
});

test("cape_is_null_without_warning_when_player_has_none", async (t) => {
    const warn = t.mock.method(console, "warn", () => {});
    const noCape = routedFetch({[PROFILE_URL]: () => profile({SKIN: {url: "http://textures.minecraft.net/texture/s"}})});
    assert.equal(await fetchCapeDataUrl(capePlayer, noCape.fetcher), null);
    const unknown = routedFetch({[PROFILE_URL]: () => new Response(null, {status: 204})});
    assert.equal(await fetchCapeDataUrl(capePlayer, unknown.fetcher), null);
    assert.equal(warn.mock.callCount(), 0);
});

test("cape_skips_invalid_uuid", async () => {
    const {fetcher, calls} = routedFetch({});
    assert.equal(await fetchCapeDataUrl({...capePlayer, account_id: "76561198000000000"}, fetcher), null);
    assert.equal(calls.length, 0);
});

test("cape_returns_null_when_rate_limited", async (t) => {
    const warn = t.mock.method(console, "warn", () => {});
    const {fetcher} = routedFetch({[PROFILE_URL]: () => new Response("", {status: 429})});
    assert.equal(await fetchCapeDataUrl(capePlayer, fetcher), null);
    assert.equal(warn.mock.callCount(), 1);
});

test("cape_rejects_unexpected_host", async (t) => {
    t.mock.method(console, "warn", () => {});
    const {fetcher, calls} = routedFetch({[PROFILE_URL]: () => profile({CAPE: {url: "http://example.com/abc"}})});
    assert.equal(await fetchCapeDataUrl(capePlayer, fetcher), null);
    assert.equal(calls.length, 1);
});
