import { followUpWindow } from "../../plugins/customer-work/follow-up-date.js";

const latest = (items) => [...items].sort((a, b) => String(b.updatedAt ?? b.createdAt ?? "").localeCompare(String(a.updatedAt ?? a.createdAt ?? "")))[0];

export function homeWorkflows({ leads, crmEnabled, crmInstalled, leadError, gbp, gbpEnabled, gbpError, externalWritesEnabled, workflows = [], now = new Date(), timeZone }) {
  const openLeads = (leads ?? []).filter((item) => !["won", "lost"].includes(item.status));
  const windowFor = (item) => followUpWindow(item.followUpDate || item.dueAt, now, timeZone);
  const lead = latest(openLeads.filter((item) => windowFor(item) === "overdue")) ?? latest(openLeads) ?? latest(leads ?? []);
  const leadClosed = ["won", "lost"].includes(lead?.status);
  const followUp = lead ? windowFor(lead) : "unplanned";
  const overdue = !leadClosed && followUp === "overdue";
  const post = gbp?.posts?.at(-1);
  const site = latest(workflows.filter((run) => run.capability?.startsWith("site.") || run.capability === "wordpress.staging.draft.create"));
  return [
    {
      key: "lead", title: "Lead follow-up", href: crmEnabled ? "/apps/crm?view=leads" : crmInstalled ? "/apps" : "/marketplace",
      trigger: lead ? lead.title : leadError ? "CRM records unavailable" : crmEnabled ? "No lead recorded" : crmInstalled ? "Turn on CRM to view enquiries" : "Enable CRM to track enquiries",
      source: lead ? [lead.source || "Unknown", lead.sourceDetail].filter(Boolean).join(" · ") : "CRM",
      decision: lead ? leadClosed ? `Marked ${lead.status}` : overdue ? "Follow-up overdue" : followUp !== "unplanned" ? "Follow-up scheduled" : "Set a follow-up" : "No decision pending",
      result: lead?.acknowledgment?.deliveryStatus === "delivered" ? "Acknowledgment delivered" : lead?.acknowledgment?.status === "sent" ? "Acknowledgment sent to provider" : leadClosed ? `Lead ${lead.status}` : "No confirmed reply yet",
      exception: leadError || (lead?.acknowledgment?.status === "failed" || ["bounced", "failed", "complained"].includes(lead?.acknowledgment?.deliveryStatus) ? "Delivery failed; review the lead" : overdue ? "Due date has passed" : "None recorded"),
    },
    {
      key: "gbp", title: "Google Business posts", href: gbpEnabled ? "/apps/google_business" : "/marketplace",
      trigger: gbp?.enabled ? "Weekly posting configured" : gbpError ? "Posting status unavailable" : gbpEnabled ? "Automatic posting is off" : "Enable Google Business app",
      source: post?.evidence?.catalogId ? "Catalog service" : "Business catalog",
      decision: gbp?.enabled ? "Owner enabled automatic posting" : "Owner must connect and enable",
      result: post?.status === "submitted" ? `Submitted to Google${post.providerState ? ` · ${post.providerState}` : ""}` : post?.status === "pending" ? "Submission needs reconciliation" : "No post submitted",
      exception: gbpError || gbp?.lastError || (gbp?.enabled && externalWritesEnabled === false ? "External writes off; posting paused" : post?.status === "pending" ? "Check Google before retrying" : "None recorded"),
    },
    {
      key: "site", title: "Website changes", href: "/apps/seo",
      trigger: site?.action || "No website change proposed",
      source: site?.capability || "SEO workspace",
      decision: site?.status === "awaiting-approval" ? "Waiting for owner approval" : site?.status === "completed" && site?.decidedAt ? "Owner approved" : site?.status === "rejected" ? "Owner rejected" : site?.status === "blocked" ? "Blocked by safety policy" : "No decision pending",
      result: site?.execution?.state === "completed" ? "Execution recorded; check change details" : "No website publish receipt recorded here",
      exception: site?.execution?.state === "uncertain" ? "Provider result uncertain; reconcile before retrying" : site?.status === "blocked" ? "Safety policy blocked this action" : "None recorded",
    },
  ];
}
