# MealMitra scheduled and outbound integrations

Deploy from the project root:

```bash
supabase functions deploy process-recurring-donations
supabase functions deploy send-notification-outbox
supabase functions deploy generate-delivery-reminders
```

Set Edge Function secrets in Supabase (never in Vite environment variables):

```bash
supabase secrets set RESEND_API_KEY=... RESEND_FROM_EMAIL="MealMitra <notifications@your-domain.example>"
supabase secrets set TWILIO_ACCOUNT_SID=... TWILIO_AUTH_TOKEN=... TWILIO_WHATSAPP_FROM="whatsapp:+14155238886" TWILIO_WHATSAPP_CONTENT_SID=HX...
```

The WhatsApp sender above is only an example format. Use the sender approved for your Twilio WhatsApp account and configure an approved Content Template SID with placeholders `{{1}}` (title) and `{{2}}` (message body). Store user phone numbers in E.164 format. WhatsApp is opt-in and disabled by default.

Both functions reject requests unless the Authorization bearer token is the Supabase service-role key. Invoke them from a trusted Supabase scheduled job, not from browser code. Configure scheduled invocations in the Supabase Dashboard (Edge Functions / Cron, depending on project UI):

- `process-recurring-donations`: every 15 minutes. It creates a **draft** from the donor's source donation; it does not automatically publish food. The donor must review and publish each occurrence.
- `send-notification-outbox`: every 1–5 minutes. It sends queued email/WhatsApp notifications and retries failures up to five attempts.
- `generate-delivery-reminders`: every 10 minutes. It alerts assigned parties when an accepted assignment's pickup window is approaching.

Use the project URL and service-role key as server-side scheduled invocation headers. Never expose the service-role key to the frontend, repository, or a client device.

Email uses Resend. WhatsApp uses Twilio's WhatsApp messaging API. If secrets are absent, delivery remains failed in the outbox with an explanatory error; in-app notifications continue to work.
