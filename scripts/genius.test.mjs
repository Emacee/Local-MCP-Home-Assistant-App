// Tests the Genius MCP on answers shaped like the Genius API's, without a
// network:  node --test scripts/genius.test.mjs
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import genius, { TOOLS } from "../local_mcp/mcps/genius/mcp.mjs";
import { call, configure, tools } from "../local_mcp/mcps/genius/server.mjs";

let answers; // [part of the url, status, body]
let asked;
globalThis.fetch = async (url, init) => {
  asked.push({ url: String(url), auth: init?.headers?.Authorization });
  const [, status, body] = answers.find(([part]) => String(url).includes(part)) ?? [null, 404, { meta: { status: 404 } }];
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
};
beforeEach(() => { answers = []; asked = []; configure({ options: { api_key: "key-123" } }); });
const run = async (name, args) => (await call(name, args)).structuredContent;
const queen = { id: 563, name: "Queen", url: "https://genius.com/artists/Queen" };

test("every tool is offered on the read address, and only those", () => {
  assert.deepEqual(tools.map((t) => t.name).sort(), [...TOOLS].sort());
  for (const t of tools) assert.equal(t.annotations.readOnlyHint, true);
  assert.deepEqual(genius.modes({}), ["read"]);
  assert.deepEqual(genius.secrets({ api_key: " key-123 " }), ["key-123"]);
  assert.equal(genius.status({ options: {} })[0].state, "warn");
});

test("search returns songs with ids and sends the key", async () => {
  answers = [["/search", 200, { meta: { status: 200 }, response: { hits: [
    { type: "song", result: { id: 1063, title: "Bohemian Rhapsody", artist_names: "Queen", url: "https://genius.com/Queen-bohemian-rhapsody-lyrics", primary_artist: queen, stats: { pageviews: 5000000 } } },
    { type: "artist", result: queen },
  ] } }]];
  const r = await run("genius_search", { q: "Bohemian Rhapsody" });
  assert.deepEqual(r.songs.map((s) => [s.id, s.title, s.primary_artist.id]), [[1063, "Bohemian Rhapsody", 563]]);
  assert.equal(asked[0].auth, "Bearer key-123");
  assert.match(asked[0].url, /text_format=plain/);
  await run("genius_search", { q: "Bohemian Rhapsody" });
  assert.equal(asked.length, 1, "answered from the cache");
});

test("a song has credits and relations, and no lyrics", async () => {
  answers = [["/songs/1063", 200, { response: { song: {
    id: 1063, title: "Bohemian Rhapsody", full_title: "Bohemian Rhapsody by Queen", artist_names: "Queen", url: "https://genius.com/Queen-bohemian-rhapsody-lyrics",
    release_date_for_display: "October 31, 1975", primary_artist: queen, featured_artists: [], album: { id: 11, name: "A Night at the Opera", url: "https://genius.com/albums/x" },
    producer_artists: [{ id: 1, name: "Roy Thomas Baker" }], writer_artists: [{ id: 2, name: "Freddie Mercury" }],
    song_relationships: [{ relationship_type: "sampled_in", songs: [{ id: 9, title: "X", artist_names: "Y", url: "https://genius.com/x" }] }, { relationship_type: "samples", songs: [] }],
    description: { plain: "A six-minute suite." }, media: [{ provider: "youtube", url: "https://youtu.be/x" }],
  } } }]];
  const r = await run("genius_song", { song_id: 1063 });
  assert.equal(r.album.name, "A Night at the Opera");
  assert.deepEqual(r.writers.map((w) => w.name), ["Freddie Mercury"]);
  assert.deepEqual(r.sampled_in.map((s) => s.id), [9]);
  assert.equal(r.description, "A six-minute suite.");
  assert.equal(r.lyrics_url, "https://genius.com/Queen-bohemian-rhapsody-lyrics");
  assert.ok(!("lyrics" in r));
});

test("annotations, most votes first; artist songs with paging", async () => {
  answers = [
    ["/referents", 200, { response: { referents: [
      { fragment: "Is this the real life?", annotations: [{ body: { plain: "Low." }, votes_total: 3, url: "https://genius.com/1" }] },
      { fragment: "Mama, just killed a man", annotations: [{ body: { plain: "High." }, votes_total: 90, verified: true }] },
    ] } }],
    ["/artists/563/songs", 200, { response: { songs: [{ id: 1063, title: "Bohemian Rhapsody", url: "u" }], next_page: 2 } }],
  ];
  const a = await run("genius_annotations", { song_id: 1063 });
  assert.deepEqual(a.annotations.map((x) => x.votes), [90, 3]);
  const s = await run("genius_artist_songs", { artist_id: 563, sort: "title", per_page: 99 });
  assert.equal(s.next_page, 2);
  assert.match(asked.at(-1).url, /sort=title/);
  assert.match(asked.at(-1).url, /per_page=50/);
});

test("without a key, or with a key Genius refuses, the answer says what to do", async () => {
  configure({ options: {} });
  await assert.rejects(call("genius_search", { q: "x" }), /api_key/);
  assert.equal(asked.length, 0, "nothing is sent without a key");
  configure({ options: { api_key: "wrong" } });
  answers = [["/search", 401, { meta: { status: 401, message: "invalid" } }]];
  await assert.rejects(call("genius_search", { q: "y" }), /refuses the API key/);
});
