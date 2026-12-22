# CRM capability review and implementation

Reviewed 16 October 2026. Reference products: [HubSpot activity timeline](https://knowledge.hubspot.com/records/manually-log-activities-on-records), [HubSpot sales reports](https://knowledge.hubspot.com/reports/create-sales-reports-in-the-sales-analytics-suite), [Pipedrive Leads Inbox](https://support.pipedrive.com/en/article/leads-inbox), [Zoho CRM sales automation](https://help.zoho.com/portal/en/kb/crm/sales-force-automation/sfa-in-zoho-crm/articles/sales-force-automation-sfa-in-zoho-crm), and open-source [Twenty](https://github.com/twentyhq/twenty) and [EspoCRM](https://github.com/espocrm/espocrm). These are product references, not copied code.

## What now works in BusinessOS

- Owner-managed contacts, leads, projects and quotations, with per-company isolation, durable storage, and case-insensitive contact email duplicate checks within each company.
- Leads have a recorded source, source detail, pipeline stage, next follow-up date, and owner-logged note/call/email/meeting timeline. Every changed stage also creates a dated history entry. A quote acceptance records the prior and won stages in its acceptance entry.
- A follow-up inbox identifies overdue, upcoming and unplanned open leads. Search, stage, source and follow-up filters can be combined; the inbox also shows stage counts. Source counts and won counts use owner-entered data, not verified ad attribution.
- A quote may be linked to a lead for the same contact. When the owner records customer acceptance with evidence, the linked lead moves to won and gets a history entry. Declining one quote does not automatically lose the lead.
- CRM offers a CSV template for up to 500 lead rows. It creates a contact and lead together, skips existing email addresses, and rolls back the entire import if a new row is invalid. The template is a mapping target for exports from other CRMs; it is not a live sync.

CSV columns: `contact_name,email,company,lead_title,detail,status,source,source_detail,follow_up_date`. The first three required columns are `contact_name`, `email` and `lead_title`; all others are optional. Download the current template from **CRM → Leads**. Accepted lead stages are `new`, `qualified`, `proposal`, `won`, `lost`; accepted sources are `unknown`, `website`, `referral`, `ads`, `walk_in`, `phone`, `partner`, `other`.
- Optional on-demand Jev ranking suggests which open leads match listed services and state a concrete need. It never changes stage or sends a message.
- Harvey CSV import creates contacts; it does not automatically create outreach or a qualified lead.
- Quote approval and customer acceptance require owner action and evidence. Emails/calls logged in CRM are owner statements, not provider delivery receipts.
- Website backends can submit key-authenticated enquiries to CRM with submission replay protection. Each new enquiry creates an owner follow-up task. With a connected Resend sender, reply permission and external writes enabled, CRM attempts one fixed acknowledgment and records the provider message ID or failure. See [reply setup](../CRM_REPLY_SETUP.md).
- Resend signed webhooks can record delivery outcomes and receive plain-text customer email into an owner inbox. The owner can link a message to a matching lead, request an editable AI draft, and send one confirmed email reply. A narrow Meta WhatsApp Cloud API connection can receive signed text messages and send one reviewed reply inside the customer service window. Google Business Profile can load reviews for a connected location and publish an owner-confirmed reply.

## Next integrations, in dependency order

1. **Website handoff:** Wire a real site backend to the new intake endpoint, verify HTTPS deployment and form behavior, and add site-side spam controls. The current site connector manages website changes but does not automatically install a form handler.
2. **Calendar and broader conversations:** Add actual meeting sync, multi-message email threads, opt-out handling before automated sequences, and approved WhatsApp templates. Current inboxes support one owner reply attempt per message, not sequences or team assignment.
3. **Ads and analytics:** Import Meta lead form and conversion events when provider permissions are approved. Link each lead to a verified campaign/source ID and later to a quote/revenue record. Show unknown attribution when the chain is incomplete; do not treat manual source labels as ROAS evidence.
4. **External CRM sync:** Offer import/export or a scoped connector for HubSpot, Pipedrive, Twenty or EspoCRM only after defining a source of truth, field mapping, ownership, deletion and conflict rules. Avoid bidirectional sync until identity and merge tests pass. EspoCRM exposes a REST API and web-to-lead concept; Twenty exposes programmable objects and workflows.
5. **Team use:** Add roles, assignment and ownership only after per-user authentication exists. The current workspace is owner-centric; automatically routing leads to teammates without identity and access control would expose customer data.

## What to verify with a real pilot

Use one real small business with permission, its actual site form, a test email/calendar account and at least 20 consented leads. Track form-to-CRM success, duplicate rate, first-response time, overdue follow-ups, stage progression and source-to-accepted-quote evidence. Real provider credentials and consent are required; synthetic local tests prove behavior and isolation but not provider acceptance or deliverability.
