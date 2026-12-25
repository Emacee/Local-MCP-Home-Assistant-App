# Changelog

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
