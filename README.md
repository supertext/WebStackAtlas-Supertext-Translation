# Web Stack Atlas

[![OpenSSF Best Practices](https://www.bestpractices.dev/projects/17925/badge)](https://www.bestpractices.dev/projects/17925)

An internal Supertext service that finds websites running a system Supertext integrates with (CMS, shop, PIM, help desk, marketing and more), in Switzerland, Liechtenstein and 30 other European countries. For each site it shows what it runs and how it was recognised, its languages, the company behind it (Swiss commercial register), the web agency that built it and a lead score. Reports compare systems and languages across countries.

- **Use it:** https://www.webstackatlas.com, sign in with your Supertext account. [User guide](docs/USER_GUIDE.md).
- **Public page:** https://www.webstackatlas.com without signing in shows the systems per country on a map (counts only), checks one website on request and takes requests for access.
- **Members:** anyone can sign up with an e-mail address and browse the systems found on each site (no company data or downloads).
- **API:** look up and scan domains from your own scripts with a key from the *API* tab; SuperAdmins can create keys that start and stop runs. [API documentation](https://www.webstackatlas.com/api/docs).
- **Run it:** Railway service with its own database on the shared Postgres. [Installation](docs/INSTALLATION.md).
- **Work on it:** Node 22, TypeScript, Hono, Postgres. [Developer guide](docs/DEVELOPER.md).

Until 26 November 2026 this was the *stack scan* tool of the [Supertext Agent Toolbox](https://github.com/supertext/Supertext-Agent-Toolbox).

## Contributing

Contributions are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE). An open source alternative to builtwith.com and Wappalyzer, made by [Supertext](https://www.supertext.com).
