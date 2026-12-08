# Deploy FrostTown on your own environment!

FrostTown's online rooms and High Scores currently run on Doni's personal Oracle Cloud server. If the game stops getting
traffic, that server will be shut down at some point. But don't worry! Hosting the backend yourself is easy, and then you can
keep playing with your friends.

The server (`server/server.mjs`) runs the online rooms, streams them to each player and keeps the High Scores. It only uses
what ships with Node (`node:http`, `node:sqlite`), so there is nothing to install besides Node itself.

## Pick a setup

**The quick way: one machine.** The server serves the game page too, so there is one address and nothing else to configure.

```sh
node server/server.mjs --web web --port 8080 --version v5
# open http://localhost:8080/
```

The server only listens on your own machine (127.0.0.1), on purpose. To let friends join, put a reverse proxy with HTTPS in
front of it (Caddy example below, without `--no-static` and `--cors-origins`) or use a tunnel service, and share that address.

**The split way: static site + API server.** Host `web/` on any static host (a CDN or static site service) and run the server
on a small VM as an API only (`--no-static --cors-origins <your site>`). The rest of this guide walks through this setup with
Caddy for HTTPS.

In the examples your game page is `https://game.example.com` and your API is `https://api.example.com`.

## What you need

- Node 24 LTS or newer (`node:sqlite` loads without a flag on Node 24). Older Node lines were not tested.
- `server/` and `web/js/engine/` (the server runs the same rules as the page). With `--no-static` it serves nothing else.
- Memory: about 60 MB RSS when idle and about 180 MB when full (300 rooms × 4 players in mid-game plus 5,000 players, the
  built-in caps). A 1 GB VM is fine. The unit below caps the heap at 256 MB and the service at 400 MB.

## Flags

| flag | split (VM, API only) | same origin |
|---|---|---|
| `--port N` | e.g. `8080` | e.g. `8080` |
| `--version v5` | yes. The client only plays with a server of its own major version (any name starting with `v5`), and High Score boards are keyed by version. | yes |
| `--no-static` | yes (API only; `--web` is used for the engine imports only) | no (serves the game) |
| `--cors-origins a,b` | `https://game.example.com` (exact origins, no trailing slash) | not needed |
| `--trust-proxy` | yes. Client IP = the **last** `X-Forwarded-For` entry, the one your proxy appended. Without it every client is 127.0.0.1 and shares one rate-limit bucket. | if behind a proxy |
| `--ip-header cf-connecting-ip` | only if the VM sits behind the Cloudflare proxy and your proxy accepts Cloudflare IPs only. Otherwise a client can set it to anything. | no |
| `--trust-identity-header` | **no** | only if an authenticating proxy in front sets `X-Demo-User` to the signed-in email and strips any client copy |
| `--data DIR` | `/var/lib/frosttown` | `server/data` (default) |

Identity without the header: `api/hello` issues a self-verifying token (random half + HMAC half, key in `DATA/token.key`). The
client keeps it in localStorage and sends it as `X-FT-Token` (and as `?token=` on the SSE stream). The token survives server
restarts, so "your best" on the High Scores stays yours in that browser. Display names are whatever players type. With
`--trust-identity-header`, the email is used only for a salted owner key, a default display name (built from the part before
the @, so it is shown to other players unless they type a name) and rate limits; the email itself is never sent to clients.

Limits per client IP (IPv6 by /64), or per signed-in person: 30 new tokens, 10 new rooms and 10 join attempts per minute.
Global caps: 300 rooms, 5,000 players, 1,000 SSE streams.

## Install (Ubuntu/Debian-like, as root)

```sh
useradd --system --home /opt/frosttown --shell /usr/sbin/nologin frosttown
git clone <this repo> /opt/frosttown/app
install -d -o frosttown -g frosttown -m 700 /var/lib/frosttown
```

## systemd unit: `/etc/systemd/system/frosttown.service`

```ini
[Unit]
Description=FrostTown online server (API)
After=network-online.target
Wants=network-online.target

[Service]
User=frosttown
Group=frosttown
WorkingDirectory=/opt/frosttown/app
ExecStart=/usr/bin/node --max-old-space-size=256 server/server.mjs --port 8080 --host 127.0.0.1 --web web --data /var/lib/frosttown --version v5 --no-static --cors-origins https://game.example.com --trust-proxy
Restart=on-failure
RestartSec=2
MemoryMax=400M
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/var/lib/frosttown
PrivateTmp=true

[Install]
WantedBy=multi-user.target
```

Run `systemctl daemon-reload && systemctl enable --now frosttown`. Logs: `journalctl -u frosttown -f`. A restart closes every
live room (players see "Server stopping."). High Scores and tokens are kept.

## Caddyfile: `/etc/caddy/Caddyfile`

```caddyfile
api.example.com {
	reverse_proxy 127.0.0.1:8080 {
		# SSE: send each event right away
		flush_interval -1
		# X-Forwarded-For is set by Caddy; drop headers the server must not believe
		header_up -X-Demo-User
		header_up -CF-Connecting-IP
	}
	# no access log: the SSE URL carries the player token as ?token=
}
```

If you have no domain for the VM, a wildcard-DNS service that maps a hostname to an IP (such as sslip.io or nip.io) works with
Caddy's automatic certificates. Open ports 80 and 443 (Caddy needs 80 for the ACME HTTP challenge) and keep the server port closed.

If the API hostname is proxied by Cloudflare, every request arrives from a Cloudflare edge IP: remove the
`header_up -CF-Connecting-IP` line, restrict Caddy to Cloudflare's IP ranges and add `--ip-header cf-connecting-ip`.

Don't add `encode` to this site: its default match covers `text/*`, which includes the SSE stream, and the API's JSON replies are
small anyway.

## Point your game page at your server

The repository ships `web/data/online.json` with no server:

```json
{"ok": false, "app": "frosttown", "api": ""}
```

so a static copy of `web/` plays offline (solo and hot seat) and says online play is unavailable. For the split deploy, change
it on the static host to:

```json
{"ok": true, "app": "frosttown", "api": "https://api.example.com/"}
```

The client reads `api`, checks `<api>api/health`, and when a server of its own major version answers, shows Online play and
High Scores against that base. When the page is served by the server itself (same origin), the server answers
`data/online.json` itself and the file on disk is not used.

## Keep your data safe

The data directory holds:
- `leaderboard.db` (SQLite in WAL mode, with `-wal` / `-shm` files next to it)
- `owner.salt` (owner keys)
- `token.key` (player tokens)

All three are created on first start. Keep them out of version control and back up all three: losing `owner.salt` or
`token.key` turns every High Score row into "not mine" and invalidates saved tokens. Use SQLite's online backup, not `cp`,
while the server runs:

```sh
sqlite3 /var/lib/frosttown/leaderboard.db ".backup '/var/backups/frosttown/leaderboard-$(date +%F).db'"
cp /var/lib/frosttown/owner.salt /var/lib/frosttown/token.key /var/backups/frosttown/
```

(Or `node -e` with `DatabaseSync(...).exec("VACUUM INTO '/path/x.db'")` if `sqlite3` is not installed.)


## API summary

- `GET api/health`: `{ok, app, version}`.
- `POST api/hello`: issues or confirms the player token.
- `GET api/leaderboard?humans=1..4&length=short|standard|long[&mode=][&version=]`: one board.
- `GET api/leaderboard/summary[?n=3][&version=]`: `{version, lengths, boards:[{length, humans, mode, total, rows (top n), best}]}`, 12 boards.
- `GET api/achievements`: `{achievements:[{id, at, length, gameId}], known}` for the caller.
- `POST api/rooms` takes `length`; `POST api/rooms/<code>/length {length}` (host, lobby).
- `POST api/rooms/<code>/act` answers `{rev, events, townFrom}`: the move's events as that seat sees them; a retried intent id
  gets the same answer. `GET api/rooms/<code>/stream` is the SSE stream (`update` events carry `by` and `townFrom`).
- `final` (game over) adds `score`, `breakdown`, `rank`, `length`, `board {version, length, mode, humans}`, `achievements {seat: ids}` and, per
  viewer, `myAchievements` and `newAchievements`.

## Check that it works

```sh
curl -s https://api.example.com/api/health
curl -si -X OPTIONS https://api.example.com/api/rooms -H 'Origin: https://game.example.com' \
  -H 'Access-Control-Request-Method: POST' -H 'Access-Control-Request-Headers: content-type,x-ft-token' | head -8   # 204 + Access-Control-Allow-Origin
```

If both commands answer, open your game page: the title screen shows **Play online** and **High Scores**. Make a room, send the
4-digit code to a friend, and have a good winter.
