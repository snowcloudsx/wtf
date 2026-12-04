# Compatibility checks

Checked on 2026-12-04 using the local Bleak server and the ChatGPT in-app browser. These are observed results, not guarantees for every feature or future site version.

| Site | URL bar result | What was checked |
| --- | --- | --- |
| Example Domain | Loaded | HTTPS document and proxied link appeared |
| Wikipedia | Loaded | Homepage, language links, and search box appeared |
| Google | Loaded | Homepage, links, and search controls appeared |
| YouTube | Loaded; one video played | Homepage controls and a watch page appeared. After an ad, the main video advanced to 2.8 seconds with playback active and media ready. Audio was not checked. |
| GitHub | Loaded | Homepage appeared and the Products menu expanded |

The authenticated configured-browser proxy completed an HTTPS `CONNECT` to Example Domain and returned HTTP 200. Login, downloads, and WebSocket features have not yet been verified. The YouTube check used `https://www.youtube.com/watch?v=dQw4w9WgXcQ`; it does not prove every video format or DRM protected playback works. A public VPS may get different results because some sites treat data-center IP addresses differently.

Opening Example Domain, then Wikipedia in the same proxy frame, and pressing Back returned to Example Domain. Reusing the frame preserves browsing history and avoids retaining a handler for each URL entered.

The address field followed Back to Example Domain and a proxied link from Example Domain to IANA's Example Domains page.

GitHub's page logged Scramjet URL rewrite errors for some values despite the visible menu working. This check does not establish that login, repository editing, or every GitHub feature works.

For a site that fails, add its URL, browser, date, and observed error to `AGENTS.md` or open an issue. Repeat the check after each Scramjet or transport update.
