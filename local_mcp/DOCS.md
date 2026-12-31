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
| `/diy/read/mcp` | DIY shops (Bouwmarkt) |
| `/solar/read/mcp` | Solar (Zonnepanelen) |
| `/fashion/read/mcp` | Clothing (Kleding) |
| `/deals/read/mcp` | Deals |
| `/ikea/read/mcp` | IKEA |
| `/airbnb/read/mcp` | Airbnb |
| `/chrono24/read/mcp`, `/chrono24/write/mcp` | Chrono24 |
| `/genius/read/mcp` | Genius |
| `/rdw/read/mcp` | RDW (kentekens) |
| `/esphome/read/mcp`, `/esphome/write/mcp` | ESPHome |
| `/homeassistant/read/mcp`, `/homeassistant/write/mcp` | Home Assistant (ha-mcp) |

A write address exists only when at least one write permission is on. Every address asks for the `access_token` once, on a sign-in page (OAuth). Approve only the ones you need.

## Connect clients

A client on your own network can use `http://<address of Home Assistant>:8110` followed by an address from the table above; leave `public_url` empty then. A client outside your network, such as Claude on the web or on a phone, needs a public address. The example below sets one up with Cloudflare Zero Trust. It uses these names; replace them with your own:

| Example | Meaning |
|---|---|
| `example.com` | your domain, managed in Cloudflare |
| `mcp.example.com` | public hostname of this app |
| `mcp-portal.example.com` | hostname of the MCP server portal (one URL for all MCPs) |
| `homeassistant.local` | address of Home Assistant on your network |

### Example: a public address with Cloudflare Zero Trust

**1. Tunnel.** Install the **Cloudflared** app in Home Assistant, or use a tunnel you already have. In the Cloudflare dashboard, go to **Networking → Tunnels**, select the tunnel, and on the **Routes** tab select **Add route → Published application**:

| Field | Value |
|---|---|
| Subdomain, domain | `mcp`, `example.com` |
| Path | empty |
| Service URL | `http://homeassistant.local:8110` |

Put no Cloudflare Access application in front of `mcp.example.com`. The app has its own sign-in (OAuth with the `access_token`), and an Access login in front of it would block the clients and the portal.

**2. App.** In the app's **Configuration**, set `public_url` to `https://mcp.example.com` (no path, no slash at the end) and restart the app. Open `https://mcp.example.com/health`: it answers `{"ok":true,...}`.

From here you can already add a single MCP to a client; see [One connector per MCP](#one-connector-per-mcp). The steps below put all of them behind one URL.

**3. MCP servers.** In **Zero Trust → Access controls → MCP Portals**, open the **MCP servers** tab and select **Add MCP server** for every address you use:

| Field | Value |
|---|---|
| Name | for example `Picnic - read` |
| HTTP URL | `https://mcp.example.com/picnic/read/mcp` |
| OAuth credentials | **Automatic (recommended)** |

Select **Save and connect server**. A sign-in page of this app opens: enter the `access_token` from Configuration. Cloudflare then loads the server's tools, and its status changes to **Ready**. Add the read and the write address of an MCP as two servers, so writing can be switched on and off on its own.

**4. Portal.** On the same page, select **Add server portal**. Under **Custom domain**, choose `example.com` with the subdomain `mcp-portal`; the portal can't share the hostname `mcp.example.com`. Add the servers from step 3, and add an Access policy that allows only you, for example **Include → Emails → your address**. Select **Save portal**.

**5. Client.** Use `https://mcp-portal.example.com/mcp`. You sign in with Cloudflare Access and see the tools of every server in the portal. In the portal you switch servers and single tools on and off.

**Claude:** Settings → Connectors → **Add custom connector**, paste the portal URL and sign in.

**Hermes:** sign in with OAuth (`auth: oauth`), or use a service token: create one in **Access controls → Service credentials**, add a policy with the action **Service Auth** for it to the portal, and put both values in `~/.hermes/.env`. Refer to them in `~/.hermes/config.yaml`:

```yaml
mcp_servers:
  home:
    url: "https://mcp-portal.example.com/mcp"
    headers:
      CF-Access-Client-Id: "${CF_ACCESS_CLIENT_ID}"
      CF-Access-Client-Secret: "${CF_ACCESS_CLIENT_SECRET}"
```

**After an update** that adds or renames tools, synchronize the server on the **MCP servers** tab, then refresh the connector in the client. A new MCP needs its own server (step 3) and a place in the portal (step 4).

### One connector per MCP

Add an address such as `https://mcp.example.com/picnic/read/mcp` directly in Claude as a custom connector, and enter the `access_token` on the sign-in page that opens. In Hermes, add the address with `auth: oauth`. Each MCP is then a connector of its own.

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

Easier, with the **Local MCP Browser** app: on the app's page, press **Inloggen bij marktplaats.nl** (or 2dehands.be). You then see a live picture of Marktplaats' own Chromium. Click in it and type, or use the box under it, and sign in as usual, a code by email included. Then press **Klaar, bewaar de sessie**. The cookies are kept in Marktplaats' own folder in Local MCP (readable only by its own user) and used at every start. Once a day, while Marktplaats is in use, the browser visits the site with them and keeps what the site sends back, so the session doesn't run out. If it runs out after all, the app's page says so. **Vergeet sessie** removes the kept cookies. A cookie pasted in `marktplaats_cookie` goes first.

Marktplaats has a Chromium of its own in the browser app, as every MCP that uses the browser does. Over the browser's control protocol a program sees everything in its browser, so a shared browser would let Chrono24's code read your Marktplaats session; with a browser each, it can't. Each MCP gets only the key to its own Chromium.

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

**Car parts** (`autoparts`) and **Tyres** (`tyres`) need no account; switch on one or both. Tyres has a switch per shop (Autobandenmarkt, BandenConcurrent, Euromaster), all on by default. Parts are searched by part number, tyres by size and season. **Test de winkels** and **Test de bandenwinkels** on the app's page ask every shop one question. The test runs in the background: the MCP's card shows a progress bar and a line per shop that turns into ✓ or ✗ with what the shop answered, and the last result stays there until the next test. You can leave the page while it runs. Both read the shops' web pages, so a shop can stop working when its site changes; the others keep working. After a refusal a shop is left alone for 10 minutes.

Car parts can also ask **Carpardoo**, **Winparts**, **AUTODOC** and **Mister-Auto**, each with its own option, off by default. Their robots.txt closes search to bots, so switching one on goes against what the shop asks and possibly against its terms, and the shop can block your IP address. Carpardoo answers plain requests. The other three keep automated visitors out, so they are read through Car parts' own Chromium in the **Local MCP Browser** app; that takes up to a minute per question. Their reader was written without access to these shops: **Test de winkels** shows whether it works for you. The [README](https://github.com/Emacee/Local-MCP-Home-Assistant-App/tree/main/local_mcp/mcps/autoparts) lists the shops that were left out and why; the [tyres README](https://github.com/Emacee/Local-MCP-Home-Assistant-App/tree/main/local_mcp/mcps/tyres) does the same for tyre shops.

**DIY shops** (`diy`, *Bouwmarkt* on the app's page) searches products by name, type or article number at **Toolstation**, **Hornbach** and **Elektramat**, with price, availability and delivery time. It needs no account. Every shop has its own option, off by default: Toolstation's and Elektramat's robots.txt close their search pages to bots, and Hornbach keeps bots out with a check. Switching one on goes against what the shop asks and possibly against its terms, and the shop can block your IP address. Toolstation and Elektramat answer plain requests. Hornbach goes through this MCP's own Chromium in the **Local MCP Browser** app and takes up to a minute; its reader was written without access to Hornbach, so **Test de winkels** shows whether it works for you. Availability is what the shop's web page says for its web shop, not the stock of one store.

**Solar** (`solar`, *Zonnepanelen* on the app's page) searches solar panels, inverters, home batteries, charging points and mounting material at **Solar Outlet** (solaroutlet.de; solaroutlet.nl leads there), **Uwsolarinstallatie Shop** and **Stralend Groen**, with price and availability. It needs no account, and every shop is on; each has its own option to switch it off. Every word of the query must be in a product's name, and Dutch words such as *omvormer*, *thuisbatterij*, *zonnepaneel* and *laadpaal* also find Solar Outlet's German names.

- **Solar Outlet** is a German shop. Each product has a price with 0 % German VAT, which is for buyers in Germany who meet its conditions, and one with 19 %; `price` is the latter. Check delivery to the Netherlands and the VAT at checkout. Its product list (about 400 products) is kept for 3 hours.
- **Uwsolarinstallatie Shop**'s robots.txt closes its search page to bots, so the MCP searches the product names in the shop's sitemap and reads the price, stock and delivery time of the best matches on their product pages. Inverters and panels there show a price without VAT only; the result says so.
- **Stralend Groen** has about 8000 products, too many to keep a list, so the MCP asks the shop's public product list (WooCommerce's Store API), which its robots.txt leaves open; it closes only the search page. Prices are as its pages show them, with 0 % VAT for solar products. Products marked *2ekans* are second-hand or returned.

Zonnefabriek isn't in it: its site shows products without prices.

**Clothing** (`fashion`, *Kleding* on the app's page) searches clothing, shoes and accessories at **Otrium**, **Zalando**, **Uniqlo** and **Suitsupply**. It needs no account and can't order anything.

- **Otrium** is on. Its own search runs in the browser, so the MCP reads the brand pages: `search_otrium` takes a brand (see `list_otrium_brands`), optionally women, men or kids, words that must be in the name or category (Dutch or English: *schoenen*, *jas*, *zwart*), a size and a highest price. It gives the price, the price before, the discount and the sizes that are still available, cheapest first. Shoes have EU sizes; jeans are `W32 L32`, also found as `32/32`. A brand with many products is read up to 360 of them; narrow with women, men or kids.
- **Zalando** and **Uniqlo** are off. Both refuse automated visitors, so `search_zalando` and `search_uniqlo` go through the Local MCP Browser app and take up to a minute. Switching one on possibly goes against the shop's terms, and the shop can block your IP address. They were written without access to the shops' pages: **Test de winkels** on the app's page shows whether they work.
- **Suitsupply** (`search_suitsupply`) is off and goes the same way. It also refuses automated visitors, and its robots.txt closes its search page to bots, so switching it on goes against what the shop asks.

**Deals** (`deals`) needs no account and has no other options. Without `shops` it looks at Kruidvat, Trekpleister, PLUS, Lidl and Albert Heijn. `diaper_deals` gives diapers on offer by price per diaper (Luier.nl and Luieraanbieding.nl) with this week's folder deals (Voordeelmuis). `folder_deals` searches the folders by keyword. `compare_prices` and `cheapest_basket` use the shelf prices of Checkjebon.nl to compare a product or a whole shopping list across supermarkets. Voordeelmuis asks for 10 minutes between requests, so a new keyword can be refused for a few minutes; a keyword asked in the last 12 hours is answered from memory. `new` marks deals that no earlier call returned. **Test de sites** on the app's page asks every site once. See [its README](https://github.com/Emacee/Local-MCP-Home-Assistant-App/tree/main/local_mcp/mcps/deals) for what it leaves out, Folderz among them.

**IKEA** (`ikea`) needs no account. It searches products and prices and reads live stock per store from IKEA's own public APIs. **Country** sets which IKEA is searched when a question names no country or store; it is NL unless you change it. A question about a store or a place in another country uses that country. The [README](https://github.com/Emacee/Local-MCP-Home-Assistant-App/tree/main/local_mcp/mcps/ikea) lists the tools.

**Airbnb** (`airbnb`) needs no account. `airbnb_search` searches stays by place, dates, guests and price, and `airbnb_listing_details` reads a listing: description, amenities, house rules and location. Prices are in US dollars, from airbnb.com. Nothing can be booked. Airbnb's robots.txt disallows its search and listing pages for bots, so every question gives an error until you switch on **Ignore robots.txt** (`ignore_robots_txt`). That goes against what Airbnb asks and possibly its terms of use, and Airbnb can block your IP address; switch it on only if you accept that. An assistant can't switch it on or off itself.

**Chrono24** (`chrono24`) needs no account, but it does need the **Local MCP Browser** app, because Chrono24 answers only a real browser. Install that app from this repository and start it. Local MCP then gets the browser's token by itself and saves it in `browser_token`; the log says "Got the token of the Local MCP Browser app". The browser app gives its token only to Local MCP's own container, and only once. To pair again, clear `access_token` in the browser app and `browser_token` here, and restart both. You can also copy the token by hand. Leave `browser_url` as it is. The read address searches listings, reads watches and dealers, gives price statistics and values a collection. **Currency** sets the prices. **Follow searches and listings** (`allow_saved_searches`) adds a write address with tools that keep searches and listings in this MCP's own folder and check them for new listings and price changes. **Test Chrono24** on the app's page reads one page through the browser. If it fails with a challenge or a 403, Chrono24's bot check refused the browser from your address; try again later, or switch off `headless` in the browser app if you switched it on.

The browser keeps no state of its own: every start has an empty profile. Chrono24's cookies are kept in Chrono24's own folder in Local MCP and given to the browser for each session. The browser stops after `idle_minutes` (default 3) without a connection, and then takes about 20 MB.

**Genius** (`genius`) needs a free API key. Sign in at [genius.com/api-clients](https://genius.com/api-clients), create an API client (any name; the website field may be any address of yours), and copy its **Client Access Token** into `api_key`. **Test de sleutel** on the app's page shows whether Genius accepts it. The tools search songs, and give credits, album, samples, the description, the songs of an artist and the annotations of a song. They don't give full lyrics: the Genius API doesn't provide them, and lyrics are shown on genius.com under licence from their writers. Every song comes with the link to its lyrics page.

**RDW** (`rdw`) needs no account and has no other options. Its one tool, `rdw-license-plate-lookup`, takes a Dutch number plate and combines the RDW's open datasets for it: the vehicle and its specifications, fuel and emissions, axles and body, the APK history, the dates of registration changes, defects found at inspections and open recalls. The RDW's open data holds no owner names. NL-Gov's `rdw_open_data_search` can search the same data more freely.

**ESPHome** needs ESPHome Device Builder 2026.10 or later, added in the **Model Context Protocol** integration, and the **Model Context Protocol Server** integration. `llm_api_id` is the last part of the address `/api/mcp/<id>` in Home Assistant; the default fits the official ESPHome Device Builder app.

| Permission | Address | Allows |
|---|---|---|
| `allow_changes` | write | creating and changing YAML, automations and secrets |
| `allow_install` | write | compiling, and installing firmware on devices |

`secrets.yaml` can't be read. A password typed directly in a device's YAML can, so use `!secret`. Home Assistant ends a call after 60 seconds; follow a long compile with `get_job`.

These permissions are the upper limit. Within it you switch reading and writing on and off per client.

**Home Assistant** (`homeassistant`) passes on the MCP of the [Home Assistant MCP Server](https://github.com/homeassistant-ai/ha-mcp) app (ha-mcp), behind this app's sign-in. It doesn't need ha-mcp's webhook proxy: once this address works, you can stop that app and remove its webhook from your clients. The ha-mcp app itself must keep running.

- `url`: the address ha-mcp shows in its log at start-up as **MCP Server URL**, such as `http://192.168.1.100:9583/private_…`. The part after the port is a secret, so keep it in this option only. It never appears in this app's logs or on its page.
- `allow_write`: off by default. Then only the tools that ha-mcp marks as read-only are offered, on the read address. On: the other tools come on the write address, such as switching devices and changing automations or settings.
- ha-mcp's own settings still apply. Its **read-only mode** and its list of disabled tools also apply here.
- **Test de verbinding** on the app's page connects again and counts the tools per address.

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

- **A client shows old tool names or titles after an update:** synchronize the server on the **MCP servers** tab in Cloudflare; then refresh the connector in the client.
- **A server in Cloudflare stays on "Waiting":** select the three dots next to it → **Re-authenticate server** and enter the `access_token`; check that `https://mcp.example.com/health` answers.
- **A client keeps asking to sign in:** check that `public_url` is exactly the address the client uses.
- **An MCP doesn't run:** its card on the app's page shows the reason; set `log_level` to `debug` for details.
