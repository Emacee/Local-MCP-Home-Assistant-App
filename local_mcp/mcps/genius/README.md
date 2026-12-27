# Genius

Songs, artists, credits and annotations from [Genius](https://genius.com), through the [Genius API](https://docs.genius.com). Read only. Needs a free API key: the **Client Access Token** of an API client at [genius.com/api-clients](https://genius.com/api-clients), entered as `api_key`.

**Source:** written for this app (MIT). It runs inside its worker, without a process or package of its own. The tools follow [genius-mcp](https://github.com/jchoi2x/genius-mcp) by jchoi2x. That project publishes no licence, and it is a Cloudflare Worker, so none of its code is used here.

| Tool | What it does |
|---|---|
| `genius_search` | songs by title, artist or a line, with ids |
| `genius_song` | title, artists, album, release date, producers, writers, samples, sampled in, covers, description, media, link to the lyrics |
| `genius_artist` | name, other names, description, social accounts |
| `genius_artist_songs` | songs of an artist by popularity or title, paged |
| `genius_annotations` | explanations of lines of a song, most votes first |

**Lyrics:** left out. The Genius API doesn't give them, and genius.com shows them under licence from their writers; genius-mcp scrapes them from the song pages. Every song has `lyrics_url`, and an annotation quotes only the short line it explains.

**How it treats Genius:** answers are kept for 30 minutes, and every request carries a user agent that says what it is.

**In this folder:** `mcp.mjs` (settings and which tools are offered), `server.mjs` (the tools). [scripts/genius.test.mjs](../../../scripts/genius.test.mjs) tests them on answers shaped like the API's.

Unofficial: not affiliated with Genius Media Group.
