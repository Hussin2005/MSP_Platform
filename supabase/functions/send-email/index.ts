// send-email — free Gmail SMTP (port 465) for the MSP platform.
//
// Modes (POST JSON):
//   { "mode": "send", "to", "subject", "text" }            one direct email
//   { "mode": "process-outbox", "limit"? }                 drain public.notification_outbox with retries
//
// Auth: the Supabase gateway only lets a valid project JWT through (anon or service-role).
// On top of that this function requires either the service-role key as the bearer token, or the
// OUTBOX_HOOK_SECRET in the x-hook-secret header (the pg_cron scheduler calls with the anon JWT
// plus this header). The function never accepts calls from browsers; no CORS headers are sent.
//
// Secrets (Dashboard > Edge Functions > Secrets, or `supabase secrets set`):
//   GMAIL_USER, GMAIL_APP_PASSWORD   Gmail account + app password (SMTP, port 465)
//   OUTBOX_HOOK_SECRET               random string, also stored in the Supabase Vault as
//                                    send_email_hook_secret so the database scheduler can call in

import { SMTPClient } from "https://deno.land/x/denomailer@1.6.0/mod.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const GMAIL_USER = Deno.env.get("GMAIL_USER") ?? "";
const GMAIL_APP_PASSWORD = Deno.env.get("GMAIL_APP_PASSWORD") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const HOOK_SECRET = Deno.env.get("OUTBOX_HOOK_SECRET") ?? "";
const MAX_ATTEMPTS = 5;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function authorized(req: Request): boolean {
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (token && token === SERVICE_ROLE_KEY) return true;
  const hook = (req.headers.get("x-hook-secret") ?? "").trim();
  return HOOK_SECRET.length > 0 && hook === HOOK_SECRET;
}

function escapeHtml(t: string): string {
  return t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// Every notification is written as plain text. Build a matching HTML part so mail clients that
// prefer HTML show a clean message: escaped text, links clickable, line breaks kept.
function textToHtml(text: string): string {
  const paragraphs = text.replace(/\r\n/g, "\n").trim().split(/\n{2,}/).map((para) =>
    "<p style=\"margin:0 0 14px\">" +
    escapeHtml(para).replace(/(https?:\/\/[^\s<]+)/g, (u) => `<a href="${u}">${u}</a>`).replace(/\n/g, "<br>") +
    "</p>"
  );
  return "<!DOCTYPE html><html><body style=\"font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1f2937\">" +
    paragraphs.join("") + "</body></html>";
}

async function sendMail(to: string, subject: string, text: string): Promise<void> {
  const client = new SMTPClient({
    connection: {
      hostname: "smtp.gmail.com",
      port: 465,
      tls: true,
      auth: { username: GMAIL_USER, password: GMAIL_APP_PASSWORD },
    },
  });
  try {
    await client.send({ from: `MSP Platform <${GMAIL_USER}>`, to, subject, content: text, html: textToHtml(text) });
  } finally {
    try { await client.close(); } catch { /* already closed */ }
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  if (!authorized(req)) return json({ error: "unauthorized" }, 401);
  if (!GMAIL_USER || !GMAIL_APP_PASSWORD) return json({ error: "SMTP is not configured" }, 500);

  let payload: Record<string, unknown>;
  try {
    payload = await req.json();
  } catch {
    return json({ error: "invalid JSON" }, 400);
  }

  if (payload.mode === "send") {
    const to = String(payload.to ?? "").trim();
    const subject = String(payload.subject ?? "").trim();
    const text = String(payload.text ?? "");
    if (!to || !subject || !text) return json({ error: "to, subject and text are required" }, 400);
    try {
      await sendMail(to, subject, text);
      return json({ ok: true });
    } catch (e) {
      return json({ ok: false, error: String(e instanceof Error ? e.message : e) }, 502);
    }
  }

  if (payload.mode === "process-outbox") {
    const limit = Math.min(Math.max(Number(payload.limit ?? 20) || 20, 1), 100);
    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
    const { data: batch, error } = await supabase.rpc("claim_outbox_batch", { _limit: limit });
    if (error) return json({ error: `claim failed: ${error.message}` }, 500);

    let sent = 0;
    let failed = 0;
    for (const row of (batch ?? []) as Array<{ id: string; to_email: string; subject: string; body: string; attempts: number }>) {
      try {
        await sendMail(row.to_email, row.subject, row.body);
        await supabase.rpc("resolve_outbox_email", { _id: row.id, _ok: true });
        sent += 1;
      } catch (e) {
        const message = String(e instanceof Error ? e.message : e).slice(0, 900);
        await supabase.rpc("resolve_outbox_email", { _id: row.id, _ok: false, _error: message });
        failed += 1;
        // A dead SMTP login will fail every row the same way; stop early and let the retry backoff handle it.
        if (row.attempts >= MAX_ATTEMPTS) break;
      }
    }
    return json({ ok: true, claimed: (batch ?? []).length, sent, failed });
  }

  return json({ error: "unknown mode" }, 400);
});
