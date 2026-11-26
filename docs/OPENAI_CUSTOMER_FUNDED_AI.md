# Customer funded OpenAI AI

Date: 2026-10-12. Product: BusinessOS for many small businesses.

## What works now

An owner can save a project-scoped OpenAI API key in **AI & Connections** and select **Use my OpenAI API key**. Chat and SEO proposals then use that workspace's key through the Responses API, with `store: false`. OpenAI is not an automatic fallback in the other modes. The key stays encrypted in the server vault, is never returned to the browser or shared with another workspace/provider, and can be removed. OpenAI API usage is billed to the API organization/project that issued the key. The owner must fund and limit that account. BusinessOS does not know its remaining balance or promise a hard spending cap.

This is *bring your own API account*, not ChatGPT sign-in. [OpenAI API billing and ChatGPT billing are separate](https://help.openai.com/en/articles/9039756-managing-billing-settings-on-chatgpt-web-and-platform). The [Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create) is the request contract and [GPT-5.4 Mini](https://developers.openai.com/api/docs/models/gpt-5.4-mini) is the current pinned default in this route. No real provider call was made during local tests.

## Requested account-based path

[Sign in with ChatGPT](https://developers.openai.com/siwc/quickstart) now separates identity from optional ChatGPT plan usage. A participating commercial app can ask an eligible user to authorize AI requests against their ChatGPT plan. Available ChatGPT credits can be used after included usage only where the user separately opts in and the app/account limits allow it. The connection gives no API key or ChatGPT conversation access. [OpenAI's user guidance](https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites) describes eligibility, limits and credit consent.

**BusinessOS has not been approved for this commercial integration.** OpenAI describes commercial access as a [limited trial](https://developers.openai.com/siwc/quickstart); the [website guide](https://developers.openai.com/siwc/website) requires an OpenAI-issued client ID and registered callback. Do not display a working “Continue with ChatGPT” action, accept a ChatGPT password, or route requests as plan funded until those exist.

Implementation after access is granted:

1. Register exact development/staging/production callbacks and obtain the permitted OAuth client and plan-usage scopes. Keep identity and plan usage consent separate.
2. Implement server-side Authorization Code with PKCE, verify issuer/audience/nonce/signature and link the verified subject to an existing BusinessOS owner explicitly. Preserve BusinessOS sessions and workspace permissions.
3. Encrypt refresh/access credentials per owner, implement refresh, disconnect, expiry and revocation. Never expose tokens to the browser or operator telemetry.
4. Add an explicit **Use my ChatGPT plan** route only when authorized and eligible. Follow the plan-usage Responses contract, which has [different preview requirements](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations) from the normal API-key route. Never silently charge a fallback key or BusinessOS account on a plan limit/error.
5. Show when a request uses the user's plan, link to ChatGPT usage controls, and test consent denial, limit exhaustion, account switch, revocation, tenant isolation and real provider responses.

The product may still charge separately for BusinessOS software, hosting or services; present that separately from the user's OpenAI funding. This route cannot replace BusinessOS subscription billing or launch acceptance.
