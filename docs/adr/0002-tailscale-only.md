# 0002 — The feed is reachable over Tailscale only

- Status: accepted (2026-12-16, owner in grill)
- Context: The server's Caddy (80/443) is shared with other projects; the cloud firewall only opens 22, 80, 443.
- Decision: Publish the feed on port 3011, reached at `http://100.89.63.96:3011` over Tailscale, like JobOps
  on 3005. No login; the private address is the protection.
- Consequences: Works from any device on the owner's Tailscale network, not from other phones. A public link
  with a secret path can be added later through Caddy.
