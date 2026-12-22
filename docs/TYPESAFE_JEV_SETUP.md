# Set up Jev lead ranking in BusinessOS

You need a TypeSafe account and an API key. You do **not** need Google, OpenAI, or a server environment variable for this feature. Your TypeSafe account pays for its own API usage.

## 1. Get a TypeSafe key

1. Open [TypeSafe Console](https://console.typesafe.ai/) and sign in or create an account. Complete any account or billing setup TypeSafe requests.
2. In the console, find its API key management area and create a key for BusinessOS. Copy the key. Console labels may change; if the key area is unavailable, check your account access or the [TypeSafe help center](https://help.typesafe.ai/).
3. Keep the key private. Paste it into BusinessOS, not into chat, a document, or source code.

## 2. Paste the key in BusinessOS

1. Sign in to BusinessOS as the company owner.
2. Open **Connections → TypeSafe Jev for lead ranking**.
3. Paste the key into **TypeSafe API key** and click **Save Jev key**. The server encrypts it in the per-owner credential vault. BusinessOS does not display the saved key again.
4. You can remove it from the same card. Saving the key does not run a paid model request.

## 3. Prepare the data and run ranking

1. In **Business profile**, enter your real industry. In **Catalog**, add the services you actually sell and mark the relevant ones active.
2. Install and enable **CRM** in Apps if needed. In **CRM → Contacts**, add a contact; then in **CRM → Leads**, create one or more leads with a useful title and details. Put the actual requested work in the details. Avoid sensitive personal information there.
3. In **CRM → Leads**, choose **Jev 1.13 stable** or **Jev 1.14 preview**, then click **Rank open leads**. This sends at most 20 new or qualified leads. It shows service fit and stated buying need on a 0–2 scale, with uncertain results marked for review.
4. Review the ranked leads yourself. This feature does not discover prospects, change CRM stages, generate messages, or contact anyone.

## What is sent and charged

On each click, BusinessOS sends the industry, up to 20 active service names, and the title and first 1,000 characters of details for up to 20 open leads to TypeSafe. It does not send contact names, email addresses or phone numbers as separate fields. **Anything written inside a lead title or details can still be sent.** No background ranking runs. The API response contains typed scores, not marketing copy.

TypeSafe currently lists both models at **$0.042 per million input tokens**, with output tokens free; confirm current pricing and limits in your TypeSafe account before use. See the [model list](https://docs.typesafe.ai/models) and [API reference](https://docs.typesafe.ai/api). The first successful ranking displays the model that answered. The key is stored only on the BusinessOS server, so keep its encrypted data and vault key backed up together.

## If it does not work

- **“Add your TypeSafe API key”**: return to Connections and save the key.
- **“TypeSafe rejected the API key”**: create or copy a valid key in the TypeSafe Console, then replace the saved key.
- **“Add an open lead”**: add a lead in `new` or `qualified` status.
- **TypeSafe 429 or temporary error**: check your account limits and [TypeSafe status](https://status.typesafe.ai/), then try again. CRM data is unchanged.
- **No useful results**: add concrete service names and lead details; Jev cannot infer missing facts. Treat rankings as suggestions, especially for non-English leads or ambiguous requests.

This guide reflects the implementation checked on 16 October 2026. TypeSafe may change its console and model availability.
