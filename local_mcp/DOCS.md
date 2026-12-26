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
| `/pricewatch/read/mcp` | Tweakers Pricewatch |
| `/aanbod/read/mcp` | Tweakers Vraag & Aanbod |
| `/autoscout24/read/mcp` | AutoScout24 |
| `/autoparts/read/mcp` | Car parts |
| `/tyres/read/mcp` | Tyres |
| `/deals/read/mcp` | Deals |
| `/ikea/read/mcp` | IKEA |
| `/esphome/read/mcp`, `/esphome/write/mcp` | ESPHome |

A write address exists only when at least one write permission is on. Every address asks for the `access_token` once, on a sign-in page (OAuth). Approve only the ones you need.

## Connect clients

There are two ways to connect. Clients on your own network can also use `http://<address of Home Assistant>:8110` in place of the public hostname; leave `public_url` empty then.

### One URL for everything: a Cloudflare MCP server portal

1. **Tunnel:** add a public hostname, for example `mcp.example.com`: type HTTP, URL `<address of Home Assistant>:8110`, no path. Put no Cloudflare Access login in front of this hostname.
2. Check `https://mcp.example.com/health`; it answers `{"ok":true,...}`.
3. **Servers:** in Zero Trust → Access controls → MCP Portals → MCP servers, add every address you use as a server with OAuth, for example `https://mcp.example.com/picnic/read/mcp`. Authenticate it with the `access_token` from Configuration.
4. **Portal:** make a portal with these servers on a hostname of its own, for example `mcp-portal.example.com`. It can't share the hostname of step 1. Allow only yourself.
5. **Client:** use `https://mcp-portal.example.com/mcp`. In the portal you switch each server on and off, so reading and writing stay separate per MCP.

**Claude:** Settings → Connectors → add a custom connector with the portal URL, and sign in.

**Hermes:** make a service token in Cloudflare Access, and add a Service Auth policy for it to the portal and to each server. Put both values in `~/.hermes/.env` and refer to them in `~/.hermes/config.yaml`:

```yaml
mcp_servers:
  home:
    url: "https://mcp-portal.example.com/mcp"
    headers:
      CF-Access-Client-Id: "${CF_ACCESS_CLIENT_ID}"
      CF-Access-Client-Secret: "${CF_ACCESS_CLIENT_SECRET}"
```

### One connector per MCP

Add an address such as `https://mcp.example.com/picnic/read/mcp` directly in Claude and enter the `access_token` on the sign-in page. In Hermes, add the address with `auth: oauth`.

## Options

| Option | Meaning |
|---|---|
| `public_url` | Address clients use; part of the sign-in data |
| `access_token` | Entered on the sign-in page. Changing it revokes every sign-in |
| `log_level` | `debug` also logs the names of the tools used |
| `idle_minutes` | An MCP that isn't used this long stops and frees its memory. `0` keeps everything running |

The first call to a sleeping MCP takes a few seconds longer. Clients still see all its tools in the meantime. After a start of the app every MCP runs once, one after the other. Picnic doesn't sleep once an e-mail address and password are filled in, because every start would check the login again.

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

**Tweakers Pricewatch** (`pricewatch`) and **Tweakers Vraag & Aanbod** (`aanbod`) need no account and have no other options. **Test de verbinding** on the app's page shows whether Tweakers answers. Both read Tweakers' web pages, so they can stop working when the site changes or limits your IP address.

**AutoScout24** (`autoscout24`) needs no account. `market` is the country whose site is searched. **Test de verbinding** on the app's page shows whether AutoScout24 answers. If it blocks your IP address, the MCP waits 10 minutes; its error then advises installing camoufox, a browser that is not part of this app.

**Car parts** (`autoparts`) and **Tyres** (`tyres`) need no account and have no other options; switch on one or both. Parts are searched by part number, tyres by size and season. **Test de winkels** and **Test de bandenwinkels** on the app's page ask every shop one question and shows which ones answer. It reads the shops' web pages, so a shop can stop working when its site changes; the others keep working. After a refusal it leaves that shop alone for 10 minutes. The [README](https://github.com/Emacee/Local-MCP-Home-Assistant-App/tree/main/local_mcp/mcps/autoparts) lists the shops that were left out and why; the [tyres README](https://github.com/Emacee/Local-MCP-Home-Assistant-App/tree/main/local_mcp/mcps/tyres) does the same for tyre shops.

**Deals** (`deals`) needs no account and has no other options. Without `shops` it looks at Kruidvat, Trekpleister, PLUS, Lidl and Albert Heijn. `diaper_deals` gives diapers on offer by price per diaper (Luier.nl and Luieraanbieding.nl) with this week's folder deals (Voordeelmuis). `folder_deals` searches the folders by keyword. `compare_prices` and `cheapest_basket` use the shelf prices of Checkjebon.nl to compare a product or a whole shopping list across supermarkets. Voordeelmuis asks for 10 minutes between requests, so a new keyword can be refused for a few minutes; a keyword asked in the last 12 hours is answered from memory. `new` marks deals that no earlier call returned. **Test de sites** on the app's page asks every site once. See [its README](mcps/deals/README.md) for what it leaves out, Folderz among them.

**IKEA** (`ikea`) needs no account. It searches products and prices and reads live stock per store from IKEA's own public APIs. **Country** sets which IKEA is searched when a question names no country or store; it is NL unless you change it. A question about a store or a place in another country uses that country. The [README](https://github.com/Emacee/Local-MCP-Home-Assistant-App/tree/main/local_mcp/mcps/ikea) lists the tools.

**ESPHome** needs ESPHome Device Builder 2026.10 or later, added in the **Model Context Protocol** integration, and the **Model Context Protocol Server** integration. `llm_api_id` is the last part of the address `/api/mcp/<id>` in Home Assistant; the default fits the official ESPHome Device Builder app.

| Permission | Address | Allows |
|---|---|---|
| `allow_changes` | write | creating and changing YAML, automations and secrets |
| `allow_install` | write | compiling, and installing firmware on devices |

`secrets.yaml` can't be read. A password typed directly in a device's YAML can, so use `!secret`. Home Assistant ends a call after 60 seconds; follow a long compile with `get_job`.

These permissions are the upper limit. Within it you switch reading and writing on and off per client.

## Security

- An assistant that reads messages or listings also reads text written by others. Keep write tools on "ask first".

## Backups

Your settings, including passwords and cookies, are part of every backup that contains this app. An app can't encrypt its own part; Home Assistant encrypts the backup as a whole, separately for each location.

- Settings → System → Backups → Configure backup settings → Locations → the cog next to each location: encryption must be on.
- Keep the encryption key (emergency kit) outside Home Assistant. Without it a backup can't be restored.
- A download from the Backups page is decrypted unless you choose the encrypted version.
- A backup app of its own, such as one for OneDrive or Google Drive, has its own password setting. Fill it in.
- `ha backups new` and the backup actions only encrypt when you give a password.

## Troubleshooting

- **A client shows old tool names or titles after an update:** in a Cloudflare portal, sync the server; then refresh the connector in the client.
- **A client keeps asking to sign in:** check that `public_url` is exactly the address the client uses.
- **An MCP doesn't run:** its card on the app's page shows the reason; set `log_level` to `debug` for details.
