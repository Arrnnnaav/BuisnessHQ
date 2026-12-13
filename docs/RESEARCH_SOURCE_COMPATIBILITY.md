# Research source compatibility

Reviewed on 26 November 2026. This document records the exact upstream revisions BusinessOS currently understands. It is a compatibility and support statement, not an endorsement, legal opinion, provider guarantee or permission to scrape a website.

BusinessOS does not bundle these repositories. Agent Reach is an optional separately installed connector. The other four projects produce files that the owner chooses to import and review locally.

| Source | Reviewed revision | BusinessOS mode | Accepted artifact | Current evidence |
| --- | --- | --- | --- | --- |
| [Agent Reach](https://github.com/Panniantong/Agent-Reach/tree/8d9ecc1f5521fe7d223cde782aaa4005695e2671) | `8d9ecc1f5521fe7d223cde782aaa4005695e2671` | Optional live connector | Schema 1 `web search` JSON envelope | Installed version 1.6.0 returned schema 1 results through its Exa backend; BusinessOS unit and packaged UI paths passed. Fresh-machine setup and provider reliability remain unverified. |
| [Google Maps Scraper Kit](https://github.com/Mahanaicoach/google-maps-scraper-kit/tree/c3e63f1934dc61e9b9ae52b56de6f0beceb0a703) | `c3e63f1934dc61e9b9ae52b56de6f0beceb0a703` | File import only | Leads or full CSV containing `title`; optional `phone`, `website`, `category`, `address` and `place_id` | Synthetic CSV and the documented header contract pass. BusinessOS has not run or bundled the scraper. |
| [First Customer Finder](https://github.com/Kappaemme-git/codex-first-customer-finder-skill/tree/d3f6964bd989745ac183edbd545c588a68451146) | `d3f6964bd989745ac183edbd545c588a68451146` | File import only | `analysis.json` with a `prospects` list | The upstream pinned demo parsed into three prospects with three HTTPS sources and was blocked as demo data. |
| [Lead Signal Scout](https://github.com/karthikselvarjn/lead-signal-scout-skill/tree/b58922242ec38030424e5ea8e48c7a4482c7a521) | `b58922242ec38030424e5ea8e48c7a4482c7a521` | File import only | `run.json` schema `2.3` | The upstream pinned example parsed into eight prospects with eight HTTPS sources and was blocked as fictional data. Other schema versions fail closed. |
| [YC Outreach](https://github.com/Vedant1521/yc-reachout/tree/def894be6efba8dcf6de80f5f526f175d362ebbd) | `def894be6efba8dcf6de80f5f526f175d362ebbd` | File import only | JSON company array written by `yc_scraper.py` | The pinned writer was inspected and its `name`, `yc_url` and `one_liner` contract is covered by tests. A live scraper run has not been accepted. |

## License and provider boundary

- Agent Reach, First Customer Finder, Lead Signal Scout and YC Outreach contain MIT license files at the reviewed revisions.
- Google Maps Scraper Kit identifies its repository code as AGPL-3.0 and its README also offers commercial licensing. BusinessOS does not grant legal clearance for commercial use and deliberately does not include, launch or modify that code.
- A repository license does not override the terms, robots rules, privacy requirements or outreach laws that apply to an upstream website or provider. The owner is responsible for deciding whether a collection method and later contact are lawful and appropriate.
- BusinessOS never treats a listing, score, directory entry or model suggestion as proof that a business wants to buy.

## Data handling

- Agent Reach sends the owner's search text to the external backend selected by Agent Reach. BusinessOS retains only a chosen source when the owner explicitly saves a prospect; it does not save every result automatically.
- Google Maps Scraper Kit can contact Google Maps, business websites and optional services according to its own settings. BusinessOS does not import its email column automatically.
- First Customer Finder and Lead Signal Scout run through the owner's separate agent/search environment. Their verification labels remain report claims; BusinessOS still requires the owner to open the source and enter the date checked.
- YC Outreach can collect on-site email addresses and generate email guesses. BusinessOS ignores every upstream email field and imports only the company name, YC listing and one-line directory description.
- None of these import paths sends outreach. Saving creates a local CRM prospect only.

## Upgrade procedure

Do not replace a reviewed revision or accepted schema silently.

1. Inspect the new upstream license, install instructions, output contract and data behavior.
2. Add or update a fixture-based parser test and prove the old test fails only for an intentional contract change.
3. Parse an authoritative upstream example where one is published, without executing unrelated install scripts.
4. Update `research-sources.js`, this document and the in-product setup link together.
5. Run the focused research tests, browser walkthrough, lint, full source suite and desktop package checks.
6. Keep the source disabled or labeled unsupported if its legal, provider or runtime acceptance is unresolved.

## Remaining acceptance

The import contracts are supported at the revisions above. The broader research-pipeline launch gate remains open until:

- Agent Reach is installed and verified on a clean supported Windows machine;
- each advertised owner journey produces relevant real results with consenting pilot owners;
- Google Maps Scraper Kit licensing and provider terms are accepted for the intended commercial offer;
- the chosen use of YC data and any later outreach has a reviewed compliance process;
- failure, revocation, rate-limit and update behavior is documented for nontechnical owners.
