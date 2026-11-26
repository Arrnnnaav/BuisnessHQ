# Set up a real staging website

This is the owner checklist for the first BusinessOS website connection. The local ABizCreator source is at `D:/UiBuildProj/abizcreator`; it currently has no Git remote or deployed staging URL. The local SEO contract passes, but that does not establish a hosted site or permission to publish.

## 1. Finish the site release gate

In `D:/UiBuildProj/abizcreator`, read `docs/STATE.md` and complete its current G3 checks and evidence. UIBuilder's `AGENTS.md` requires G3 and then a G3.5 approval for the **exact named target** before any external preview or deployment. Give the owner the final artifact, target host/domain and rollback plan for that approval. Do not treat an earlier design preference as release approval.

## 2. Create a site repository

Create a private repository in a GitHub organization you control. Record its HTTPS repository URL and default branch. After checking the site source for secrets and receiving the applicable G3.5 approval, connect the existing local repository and push the approved commit:

```powershell
cd D:\UiBuildProj\abizcreator
git status --short
git remote add origin https://github.com/OWNER/REPO.git
git push -u origin HEAD
```

Replace `OWNER/REPO` with the repository you created. If `origin` already exists later, inspect it with `git remote -v` instead of adding another one. Keep the site repository separate from BusinessOS and UIBuilder.

## 3. Create an HTTPS staging deployment

Choose a host in your account and import that repository. Use an HTTPS preview or staging hostname such as `staging.yourdomain.example`; record the actual URL and deployed commit SHA. The site has Cloudflare configuration, but the hosting provider remains your choice. Configure the site's required server-side secrets in the host's secret manager and use test credentials. Keep staging out of search indexes. The canonical production URL in `content/site.json` and `seo.manifest.json` is `https://abizcreator.com`; do not change it to the staging hostname solely for preview.

You need an HTTPS BusinessOS endpoint reachable from that host to test form intake. The local Docker smoke test binds to loopback and is not a public endpoint. Put a supported HTTPS proxy in front of BusinessOS and verify its health and backup/restore on the named environment before sending real customer data.

## 4. Connect the form and website workflow

The UIBuilder **marketing starter template** and current ABizCreator site support BusinessOS CRM intake through `BUSINESSOS_INTAKE_URL` and `BUSINESSOS_INTAKE_KEY`, set only as server-side host secrets. Generate the owner-specific intake key in BusinessOS and use the exact `/api/crm/intake/{ownerId}` endpoint. Test an actual form submission, retry and visible failure on staging. Keep the key out of Git, frontend variables, screenshots and chat. The form does not request automated reply consent, so its handoff sets `replyAllowed: false`.

For SEO site changes, record the GitHub repository URL, production HTTPS URL, default branch and owner-scoped GitHub permission in BusinessOS. Run `npm run site:check -- --site=D:/UiBuildProj/abizcreator`, then prove the full PR → preview → separate publish approval → live response → revert flow on the approved staging target. A local contract pass is only a file validation result.

## 5. Send back these non-secret values

- GitHub repository URL and default branch
- Staging HTTPS URL and deployment host
- BusinessOS staging HTTPS URL
- Approved deployment commit SHA and G3/G3.5 evidence location

Enter credentials in the products or host secret managers, never in chat. A payment provider and production host are still undecided; subscription billing and general launch acceptance wait for those selections and real provider tests.
