// Genius: songs, artists and annotations from the Genius API. Needs a free
// API key (Client Access Token) and only reads.
export const TOOLS = ["genius_search", "genius_song", "genius_artist", "genius_artist_songs", "genius_annotations"];

export default {
  id: "genius",
  title: "Genius",
  label: "Genius",
  uid: 2015,
  modes: () => ["read"],
  // Runs inside its worker, without a process of its own; see core/local.mjs.
  local: () => import("./server.mjs"),
  secrets: (options) => [String(options.api_key ?? "").trim()].filter(Boolean),
  classify: (tool) => (TOOLS.includes(tool.name) ? { mode: "read" } : {}),
  status: ({ options }) => [String(options.api_key ?? "").trim()
    ? { state: "ok", text: "API-sleutel ingevuld" }
    : { state: "warn", text: "vul api_key in (gratis via genius.com/api-clients)" }],
  actions: {
    test: { label: "Test de sleutel", run: async () => (await import("./server.mjs")).testKey() },
  },
};
