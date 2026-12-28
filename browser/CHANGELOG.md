# Changelog

## 0.2.1

- A Chromium that stops can no longer take the app down with it: removing its profile while its helper processes still write there is tried again instead of failing.

## 0.2.0

- A Chromium of its own for every MCP, as a user of its own, reached with that MCP's own key. Needs Local MCP 0.14.0.

## 0.1.0

- First version: Chromium from Debian behind a small gateway, with an access token, a fresh profile per start, a stop after `idle_minutes` without connections, and pairing: the token goes to Local MCP by itself.
