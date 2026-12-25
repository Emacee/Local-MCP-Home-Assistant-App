# Local MCP

## Set up

1. In **Configuration**, switch on the MCPs you want and fill in their settings.
2. Set `public_url` if clients connect from outside, for example `https://mcp.example.com` (no path).
3. Start the app. If `access_token` is empty, one is generated and appears in Configuration.
4. Open the app's page in the sidebar for the addresses and the state of each MCP.

## Addresses

| Address | Tools |
|---|---|
| `/nlgov/read/mcp` | NL-Gov |
| `/marktplaats/read/mcp`, `/marktplaats/write/mcp` | Marktplaats |
| `/picnic/read/mcp`, `/picnic/write/mcp` | Picnic |
| `/fli/read/mcp` | Fli |

A write address exists only when at least one write permission is on. Every address asks for the `access_token` once, on a sign-in page (OAuth). Approve only the ones you need.

## Connect through Cloudflare

1. Tunnel: add a public hostname, type HTTP, URL `<address of Home Assistant>:8110`, no path. Put no Cloudflare Access login in front of this hostname.
2. Check `https://<hostname>/health`; it answers `{"ok":true,...}`.
3. Add each address as an MCP server with OAuth in a Cloudflare MCP server portal, or directly as a custom connector in Claude.

## Options

| Option | Meaning |
|---|---|
| `public_url` | Address clients use; part of the sign-in data |
| `access_token` | Entered on the sign-in page. Changing it revokes every sign-in |
| `log_level` | `debug` also logs the names of the tools used |

**NL-Gov** works without keys. Tools that need a key stay hidden until it is filled in: `knmi_api_key`, `overheid_api_key`, `dso_api_key`, `ned_api_key`, `ep_online_api_key`, `ns_api_key`, `dnb_api_key`, `gehoord_key`. `bag_api_key` and the LiDO login only add detail.

**Marktplaats** searches without an account. For your account, log in on marktplaats.nl in a browser, open the developer tools (F12) → Network, click a request to `www.marktplaats.nl` and copy the full `Cookie` request header into `marktplaats_cookie`. For 2dehands.be use `tweedehands_cookie`. The session ends when you log out in that browser.

| Permission | Address | Allows |
|---|---|---|
| `allow_account_read` | read | your messages, listings, favourites and bids |
| `allow_favorites` | write | adding and removing favourites |
| `allow_messages` | write | sending messages |
| `allow_listing_changes` | write | extending your listings |
| `allow_bids` | write | placing bids, which are binding |

**Picnic** needs `email` and `password`. If Picnic asks for a 2FA code, request and enter it on the app's page.

| Permission | Address | Allows |
|---|---|---|
| `allow_account_details` | read | your profile, payment profile and wallet |
| `allow_cart_changes` | write | changing the cart and saved recipes |
| `allow_delivery_changes` | write | choosing a slot, cancelling, rating, mailing an invoice |

**Fli** needs no account. `default_currency`, `default_cabin_class` and `max_results` apply when the assistant names none.

These permissions are the upper limit. Within it you switch reading and writing on and off per client.

## Security

- `/data`, and so every backup, contains your settings, including passwords. Encrypt your backups.
- An assistant that reads messages or listings also reads text written by others. Keep write tools on "ask first".

## Troubleshooting

- **A client keeps asking to sign in:** check that `public_url` is exactly the address the client uses.
- **An MCP doesn't run:** its card on the app's page shows the reason; set `log_level` to `debug` for details.
