# Changelog

## 0.20.0

- New MCP Home Assistant: passes on the MCP of the Home Assistant MCP Server app (ha-mcp) behind this app's sign-in, so its webhook proxy is no longer needed. The read tools are on the read address; the write tools come on the write address with `allow_write`.
- Autobanden: a switch per shop (Autobandenmarkt, BandenConcurrent, Euromaster) on the Configuration tab. All are on by default.

## 0.19.4 (not released)

- Autobanden: a switch per shop (Autobandenmarkt, BandenConcurrent, Euromaster) on the Configuration tab. All are on by default.

## 0.19.3

- The MCPs on the Configuration tab are in alphabetical order.
- Chrono24: after Cloudflare's check passed, the source still saw the 403 of the check and gave the error "Upstream returned HTTP 403". The page it then shows is used now.

## 0.19.2

- Clothing can also search **Suitsupply**, through the Local MCP Browser app. It is off by default: Suitsupply refuses automated visitors, and its robots.txt closes its search page to bots.

## 0.19.1

- Clothing can also search **Uniqlo**, through the Local MCP Browser app. It is off by default, like Zalando.

## 0.19.0

- New: **Clothing** (*Kleding*), clothing, shoes and accessories at Otrium (on; per brand, with discount and available sizes) and Zalando (off; through the Local MCP Browser app).

## 0.18.0

- The buttons on the app's page start a job in the background, so a long test no longer runs into a time limit and gets lost. The MCP's card shows its progress: a bar, and a line per shop that turns into ✓ or ✗ with what the shop answered. The last result stays in the card. Car parts, Tyres and DIY shops report per shop.
- New: **Solar** (*Zonnepanelen*), solar panels, inverters, home batteries and charging points at Solar Outlet, Uwsolarinstallatie Shop and Stralend Groen, with price and availability. Every shop is on and can be switched off one by one.

## 0.17.0

- DIY shops (Bouwmarkt): products, prices and availability at Toolstation, Hornbach and Elektramat, each with its own option, off by default. Hornbach goes through the Local MCP Browser app.

## 0.16.1

- Configuration: Chrono24's "Zoekopdrachten en advertenties volgen" showed the description of IKEA's country; that description is back under IKEA's "Land". A test now catches a key that appears twice in the configuration or its translations, and an option without a name.

## 0.16.0

- RDW: everything the RDW's open data knows about a Dutch number plate, from [RDW-MCP](https://github.com/jodur/RDW-MCP) by jodur. Off by default, no account needed.

## 0.15.0

- Genius: songs, artists, credits, samples and annotations, from the Genius API with your own free API key (`api_key`). Off by default. Lyrics are not included; every song links to its lyrics page.

## 0.14.0

Needs Local MCP Browser 0.2.0: update both.

- Marktplaats and 2dehands: sign in on the app's page, in a live picture of Marktplaats' own browser, instead of copying a cookie. The session is kept in Marktplaats' own folder and renewed once a day while it is used.
- Every MCP that uses the browser app gets a Chromium of its own, so no MCP can see another's pages or cookies.
- Car parts: Carpardoo, Winparts, AUTODOC and Mister-Auto, each with its own option, off by default. Their robots.txt closes search to bots. The last three go through the browser app.

## 0.13.0

- Chrono24: watch listings, prices, price statistics and dealer ratings, from [chrono24-mcp](https://github.com/samiashi/chrono24-mcp). It uses the new **Local MCP Browser** app, a shared browser that starts only when an MCP needs it; fill in `browser_token`. Off by default. Local MCP gets the browser's token by itself.
- Fli takes about 20 MB less memory: it uses the MCP SDK's own FastMCP instead of the separate fastmcp package, with the same tools and results.

## 0.12.0

- Less memory: NL-Gov, Picnic, IKEA and Airbnb now run inside their own worker instead of as a second Node process, and use its copy of the MCP SDK. Awake, they take 8 to 19 MB less each, about 110 MB together with everything awake. Nothing changes in what they do, or in how the MCPs are kept apart.

## 0.11.0

- New: **Airbnb** (`airbnb`, `/airbnb/read/mcp`): search stays by place, dates, guests and price, and read the details of a listing. Off until you switch it on, only reads. Airbnb's robots.txt disallows this for bots; it only works with the new option **Ignore robots.txt** switched on. Source: mcp-server-airbnb 0.4.0, commit `2674406`.

## 0.10.0

- New: **IKEA** (`ikea`, `/ikea/read/mcp`): search products and prices, and check live stock per store, also for a whole shopping list, and find the store that has everything. Searches IKEA Nederland unless you pick another country or the question names one. Off until you switch it on, only reads. Source: ikea-mcp 2.2.0, commit `bf52b32`.

## 0.9.0

- Car parts and tyres are now two MCPs, each with its own address and switch: **Car parts** (`autoparts`, `/autoparts/read/mcp`) with `search_part`, and **Tyres** (`tyres`, `/tyres/read/mcp`) with `search_tyres`. Tyres is off until you switch it on, also if you used it in Car parts before; add its address to your MCP client.

## 0.8.0

- New: **Deals** (`deals`): diapers on offer by price per diaper (Luier.nl and Luieraanbieding.nl: Kruidvat, Trekpleister, Albert Heijn, PLUS and web shops), this week's folder deals by keyword (Voordeelmuis), and shelf prices of supermarkets for a product or a whole shopping list (Checkjebon.nl). It marks deals that are new since the last question. Off until you switch it on, only reads, and has a test of every site on the app's page.
- New logo: a Swiss chalet with a server, the Gotthard behind it.

## 0.7.0

- An MCP that isn't used for 10 minutes now stops and frees its memory. The next request starts it again, which takes a few seconds. Clients keep seeing all tools. Set `idle_minutes` to change the time; `0` keeps everything running, as before.
- Picnic never sleeps once an e-mail address and password are filled in, so that it doesn't have to log in again for this.
- NL-Gov and Picnic, which run on Node, use less memory.
- After a start of the app the MCPs start one after the other instead of all at once.

## 0.6.0

- New: **Car parts and tyres** (`autoparts`): compares part prices at Motointegrator and MijnAutoOnderdelen by part number, and tyre prices at Autobandenmarkt, BandenConcurrent and Euromaster by size. Off until you switch it on, only reads, and has a test of every shop on the app's page.
- Less memory: every process of the app itself now has a smaller buffer, and an MCP written for this app runs without a second process.

## 0.5.0

- New: **AutoScout24**: search cars, read advertisements, compare prices and look up dealers. Off until you switch it on, only reads, and has a connection test on the app's page. Source: autoscout24-mcp 0.2.3, commit `c471e22`, without its browser fallback. The source has no published licence yet; see its README in the repository.

## 0.4.1

- Fixed: every ESPHome tool stayed hidden, because Home Assistant puts `esphome-device-builder__` in front of the names.

## 0.4.0

- New: **ESPHome**, the MCP server of ESPHome Device Builder, with separate permissions for changing configuration and installing firmware. Replaces the separate ESPHome MCP Proxy app. The app now has access to the Home Assistant API for this; only a separate process holds that token, and it can only call the ESPHome tools.
- `secrets.yaml` can't be read through the ESPHome MCP.
- Fixed: Fli gave prices in dollars instead of `default_currency` when the assistant named no currency.

## 0.3.1

- Every tool title now starts with its MCP, for example "Marktplaats · Analyze prices". Clients showed only the title, so it wasn't clear which service a tool belonged to. The names of the tools stay the same. Sync the servers in a Cloudflare portal once and refresh the connector in Claude to see it.

## 0.3.0

- New: **Tweakers Pricewatch**. Source: tweakers-mcp 0.1.0, commit `37042e2`.
- New: **Tweakers Vraag & Aanbod**. Source: tweakers-aanbod-mcp 0.1.0, commit `65f166d`.
- Both are off until you switch them on, only read, and have a connection test on the app's page.
- Documentation: connecting through a Cloudflare portal, connecting Hermes, and encrypted backups.

## 0.2.0

- New: **Fli**, flight search through Google Flights. Off until you switch it on. Source: Fli 0.11.1, commit `f43a92d`.
- The base image is now named in the Dockerfile; the deprecated `build.yaml` is gone.
- Fixed: a request in the first seconds after a start waits until the MCP is up, instead of failing with 503.

## 0.1.1

- Examples use `https://mcp.example.com` as the public address.

## 0.1.0

First version.

- NL-Gov, Marktplaats and Picnic in one app, each with its own on/off switch.
- Separate read and write addresses per MCP, each with its own sign-in.
- Every MCP runs as its own user with its own folder, socket and settings.
- Status page with the addresses, tools, source and Picnic 2FA.
- Sources: NL-GOV-MCP `4fafe62`, marktplaats-mcp `98632c9`, mcp-picnic `b7a7f31`.
