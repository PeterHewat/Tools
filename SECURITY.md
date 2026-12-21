# Security Policy

These are static, client-side tools. There is no server and no account: everything a tool stores
stays in your own browser, and nothing you draw or import is sent anywhere. The public site's index
page may send anonymous page-view analytics to Cloudflare. The tools' own pages load no analytics.

Every page carries a Content-Security-Policy that lets it run only the site's own scripts and send
requests only to the site itself (the index also to Cloudflare, for the analytics). Notes can load
images from other sites, once that is switched on in its settings.

## Reporting

Report a vulnerability privately through
[GitHub Security Advisories](https://github.com/PeterHewat/Tools/security/advisories/new).
Please do not open a public issue for an undisclosed vulnerability.

## Scope

In scope: anything that could run attacker-controlled code in a visitor's browser, or read data
out of it — for example a file an app imports (SVG, JSON) being parsed unsafely.

Out of scope: the absence of a backend, rate limiting or authentication. There is none by design.
