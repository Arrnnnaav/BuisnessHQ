# Specification: consent-based WhatsApp automation

**Status:** approved by owner on 27 November 2026

## Objective

Let a small business schedule useful transactional and marketing WhatsApp messages through Meta’s Cloud API without enabling spam, bypassing template review or losing delivery evidence.

## Contract

- Every recipient must have durable opt-in evidence containing source, purpose, captured time and phone number. Opt-out immediately suppresses all non-essential sends.
- Outside Meta’s permitted customer-service context, only an approved provider template may be scheduled. Template name, language, category, current provider status and variables are pinned at approval.
- Supported initial triggers are invoice issued/due/overdue, payment receipt, appointment confirmation/reminder, job update, review request and owner-created campaign.
- Marketing campaigns require a separately recorded marketing opt-in, exact audience preview and owner approval. Imported or scraped phone lists are rejected.
- Quiet hours, recipient frequency limits, global daily caps and a kill switch apply before claim and again before provider submission.
- Text and approved template media headers are supported. Media must be owner-owned/uploaded or an explicitly approved generated draft.
- Each scheduled send has an idempotency key, immutable approved payload hash, provider message ID and webhook-derived sent/delivered/read/failed state.
- Uncertain provider outcomes reconcile before retry. Tokens and webhook secrets remain encrypted and never enter exports or logs.
- AI may draft message/template text and variables but never chooses recipients or authorizes a send.

## Provider requirements

Use Meta Cloud API `/PHONE_NUMBER_ID/messages`, current version headers, `whatsapp_business_messaging` for sends and `whatsapp_business_management` for template management. Templates may be utility, marketing or authentication and must be provider-approved before use. Source: [Meta WhatsApp Business Platform](https://developers.facebook.com/documentation/business-messaging/whatsapp/overview/) and [message templates](https://developers.facebook.com/docs/graph-api/reference/whats-app-business-account/message_templates/).

## Acceptance

Consent/opt-out, template sync, variable validation, audience preview, timezone/quiet-hours scheduling, limits, duplicate claims, provider timeout reconciliation, signed webhooks, tenant isolation, audit/export/delete and a mocked provider contract pass before any live send is enabled.
