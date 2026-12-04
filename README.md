# Bleak proxy

Bleak has two access modes:

- A public URL bar website powered by [Scramjet](https://github.com/MercuryWorkshop/scramjet) 2.x and a Wisp transport.
- An authenticated HTTP proxy for a configured browser. It listens only on `127.0.0.1` and is reached through SSH forwarding.

This is a small beta, not a claim that every site works. Some sites block data-center IP addresses or depend on browser features that a URL rewriting proxy cannot fully reproduce. The configured browser proxy uses ordinary HTTPS CONNECT and generally has better compatibility.

## Run locally

Install Node.js 22 or newer, then:

```sh
npm ci
npm start
```

Open `http://127.0.0.1:8080`. The browser components are pinned in `package-lock.json` and loaded from local packages at startup, so server restarts do not download them. Service workers require HTTPS on a public domain; localhost works over HTTP.

The UI and browser runtime files are loaded into memory at startup. Restart the server after editing or upgrading them. The HTML is never cached, while versioned JavaScript and runtime files are cached for repeat visits.

The private browser proxy is disabled unless `PROXY_CREDENTIAL` is set. Run `npm run proxy:credential` to generate a username, random password, and credential hash. Save the password once; only the hash goes in the service environment file. For a local test, set `PROXY_CREDENTIAL` to the generated line and restart the server. The proxy then listens on `127.0.0.1:3128`.

## VPS recommendation and deployment

For a North American beta under $20/month, start with DigitalOcean's **Basic Regular Droplet, 2 vCPUs, 2 GiB RAM, New York**, listed at **$18/month** with 3,000 GiB transfer [on its pricing page](https://www.digitalocean.com/pricing/droplets). Domain and any excess transfer cost extra. Buy it only when ready to deploy; the code does not provision a server.

1. Create an Ubuntu 24.04 Droplet with SSH key access. Point a domain's `A` record to its public IPv4 address. Permit inbound TCP 22, 80, and 443. Do not open 8080 or 3128.
2. Install Node.js 22 or newer from the [official Node.js distribution instructions](https://nodejs.org/en/download), plus Caddy and Git. Create a system user named `bleak` with `/opt/bleak` as its home. Copy or clone this repository to `/opt/bleak`, then run `npm ci --omit=dev` there as `bleak`.
3. Run `npm run proxy:credential` and store the resulting `PROXY_CREDENTIAL=...` line in `/etc/bleak/bleak.env`, readable only by root and the service. Add `HOST=127.0.0.1`, `PORT=8080`, and `FORWARD_PORT=3128` to that file. Keep the displayed password somewhere safe.
4. Change `proxy.example.com` in [`deploy/Caddyfile`](deploy/Caddyfile) to your domain and copy it to `/etc/caddy/Caddyfile`. Install [`deploy/bleak.service`](deploy/bleak.service) at `/etc/systemd/system/bleak.service`. Give the `bleak` user ownership of `/opt/bleak`. Run `sudo systemctl daemon-reload`, `sudo systemctl enable --now bleak`, and `sudo systemctl reload caddy`.
5. Check `https://your-domain/healthz` and open a normal HTTPS site in the URL bar. Watch `journalctl -u bleak -f` and VPS transfer usage during the beta.

To use the configured browser proxy, create an SSH tunnel from the browser device:

```sh
ssh -N -L 3128:127.0.0.1:3128 your-ssh-user@your-vps
```

Set the browser's HTTP and HTTPS proxy to `127.0.0.1:3128` and enter the generated proxy username and password when prompted. Keep the SSH tunnel running. The tunnel encrypts the connection to the VPS; the proxy port stays unavailable from the public internet.

## Checks

Run `npm test` for credential and destination filtering checks. Before opening the public service, test a small compatibility list in current Chrome and Firefox: static pages, redirects, search, logins, video, downloads, cookies, and WebSockets. Record site-specific failures. Benchmark direct browsing versus both proxy modes from the same client and region, including page load time and simultaneous sessions. Increase VPS size only after CPU, memory, or transfer measurements show a limit.

Run `npm run bench -- http://127.0.0.1:8080/ 500 20` to measure local UI response throughput and p50/p95/p99 latency. This measures the app endpoint only, not remote website loading or total browsing speed.

The URL bar mode caps Wisp connections and streams, admits up to 1,200 new Wisp connections per minute, blocks private destinations, and limits outgoing Wisp data to 2 GiB per IP per hour by default. Set `MAX_IP_EGRESS_MB_PER_HOUR` to change the data cap. Both modes share a bounded 10-second cache of public DNS answers. The configured proxy blocks private destinations, restricts destination ports, and requires credentials. A public launch should also have a way to handle abuse reports and bandwidth alerts. Set a spending alert with the VPS provider.

## License

Bleak is AGPL-3.0-only. Scramjet and libcurl-transport are AGPL-3.0-only; Wisp JS is LGPL-3.0. Preserve their license notices. The [public source repository](https://github.com/snowcloudsx/wtf) is linked from the app's credits page.
