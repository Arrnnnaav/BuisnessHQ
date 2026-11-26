# Google Business Profile posts

BusinessOS can connect an owner's Google Business Profile through OAuth and publish factual weekly posts to one chosen location. It selects unused active catalog descriptions, using Search Console impressions as a ranking hint when present. It stops when no new verified topic remains. The owner can stop or disconnect the automation in the app.

Setup: configure `GOOGLE_BUSINESS_CLIENT_ID`, `GOOGLE_BUSINESS_CLIENT_SECRET`, and `BUSINESSOS_PUBLIC_ORIGIN` on the server. Register `/api/google-business/oauth/callback` under that public origin as the OAuth redirect URI. An approved Google Business Profile API project and owner authorization are required for real posting.

Before starting, the owner needs a business name, city, HTTPS website, an active catalog item with a useful description, the global external-write switch, and the app's separate automatic posting opt-in. The current timer runs in one always-on server process. Add a durable queue before horizontal scaling. Provider review status is recorded when a post is submitted, not continuously synchronized.

Reviews, replies, insights, automated photography and guaranteed local rankings are outside the current implementation.
