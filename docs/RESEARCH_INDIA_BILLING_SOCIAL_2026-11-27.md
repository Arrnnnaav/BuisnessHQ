# India billing and social publishing research

**Date:** 27 November 2026

## India invoice findings

CBIC Rule 46 requires a GST tax invoice to carry supplier name, address and GSTIN; a financial-year-unique serial number; issue date; recipient identity and GSTIN/UIN when registered; prescribed recipient/address details for applicable unregistered supplies; HSN/SAC; description; goods quantity/unit where applicable; total and taxable value; tax rate and tax amount split by CGST, SGST/UTGST, IGST and cess; place of supply for inter-state supply; delivery address when different; reverse-charge indication; and signature/digital signature. Source: [CBIC invoice rules](https://cbic-gst.gov.in/gst-invoice-rules.html) and [CGST Rules, Rule 46](https://cbic-gst.gov.in/pdf/cgst-rules-18042018.pdf).

The current notified e-invoicing threshold is aggregate turnover of ₹5 crore or more in any preceding financial year from 2017-18, effective 1 August 2023. Eligible B2B/export documents must be reported through an Invoice Registration Portal and carry the returned IRN/signed QR data; BusinessOS must not invent either. Sources: [Notification 10/2023](https://einvoice6.gst.gov.in/content/wp-content/uploads/2023/05/GST-notification-10-central-tax-english-2023.pdf) and [GSTN e-invoice overview](https://tutorial.gst.gov.in/downloads/news/e_invoice_overview.pdf).

Implementation consequence: provide owner-entered GST registration and tax classification, compute exact integer tax amounts, label non-GST bills honestly, and block an “e-invoice” claim unless a real IRP receipt is imported. The owner must confirm applicability with an accountant; BusinessOS does not file GST returns.

## Publishing findings

- Google Business Profile supports standard, event and offer local posts, CTA buttons, optional photo media by public `sourceUrl`, and provider-side `scheduledTime`. Product posts are not available through this API. Sources: [Google post guide](https://developers.google.com/my-business/content/posts-data) and [Local Posts resource](https://developers.google.com/my-business/reference/rest/v4/accounts.locations.localPosts).
- Google reviews posts and can leave them processing or reject them. Content must be relevant and professional; regulated products, unverified contact details and unsafe links have restrictions. Sources: [post help](https://support.google.com/business/answer/7342169) and [content policy](https://support.google.com/business/answer/7213077).
- Facebook Pages support text/photo publishing and scheduled Page posts with a Page access token and permissions. Source: [Page feed](https://developers.facebook.com/docs/graph-api/reference/page/feed/) and [scheduled posts](https://developers.facebook.com/docs/graph-api/reference/page/scheduled_posts/).
- Instagram professional publishing requires the current Instagram publishing permissions and media-container workflow; access and account eligibility must be verified at connection time. Source: [Instagram API changelog](https://developers.facebook.com/docs/instagram/platform/instagram-api/changelog/).
- LinkedIn’s Posts API supports organic text, images, multi-image, video, documents and articles. Organization publishing needs `w_organization_social`, an eligible Page role, version headers and vetted Community Management access. Sources: [Posts API](https://learn.microsoft.com/en-ca/linkedin/marketing/community-management/shares/posts-api?view=li-lms-2025-07) and [Community Management overview](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/community-management-overview).

## Product contract

AI may research owner-supplied Search Console evidence, catalog facts, locations and approved business language, then propose platform-specific text, keywords and an image brief. It may generate a visual only as a draft. No generated claim, keyword, image or provider write bypasses exact owner approval. Every scheduled item pins the approved text, media hash, destination, publish time and provider receipt. Text-only remains supported. Failed or uncertain provider calls reconcile before retry.

