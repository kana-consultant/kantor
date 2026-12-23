# Public lead intake

A tenant's public website can send contact-form submissions straight into
**Marketing → Leads**. Each accepted submission becomes a lead with source
channel `website` and status `new`. Users who can view leads get an in-app
notification.

## Endpoint

```
POST https://<tenant kantor domain>/api/v1/public/leads/contact-inquiry
Content-Type: application/json
```

- **No auth.** Send no cookies and no `Authorization` header. Use `credentials: "omit"`, or simply leave `credentials` unset with `fetch`.
- **Tenant.** The tenant comes from the host you call, just like the rest of the API.
- **CORS.** Any origin may call it, without credentials. A server-side caller (a Next.js route handler, for example) needs no CORS at all.
- **Rate limit.** Five requests per visitor IP per ten minutes. Behind Cloudflare, the limiter uses `CF-Connecting-IP`.
- **Body limit.** 64 KB.

## Body

The server trims every field. Optional fields longer than their cap are cut to the cap. Required fields over their cap are rejected.

### Required

| Field | Cap | Notes |
|---|---|---|
| `name` | 120 | |
| `company` | 160 | |
| `problem` | 4000 | |
| `email` *or* `whatsapp` | 200 / 40 | At least one. `email` must be a valid address on a domain that can receive mail (see below). `whatsapp` is digits with an optional leading `+`; spaces, `-`, `(`, `)` and `.` are removed before checking, leaving 6–20 digits. |

#### Email domain check

Once the rest of the form is valid, the server looks up the email's domain in DNS. It answers 422 with `missing: ["email"]` when the domain does not exist, has neither an MX nor an address record, or publishes a null MX (`example.com` does, so use a real domain when testing). A valid `whatsapp` does not make up for a bad `email`; leave `email` out instead.

If DNS gives no answer within 3 seconds, the submission is accepted. The check does not prove that the mailbox itself exists.

### Optional (general)

| Field | Cap |
|---|---|
| `role` | 120 |
| `size` | 40 |
| `industry` | 120 |
| `wants` | string[], up to 6 items × 80 |
| `timing` | 60 |
| `notes` | 4000 |
| `source` | 60 (the form, e.g. `contact`, `ai-training`) |

### Optional (training form)

| Field | Cap |
|---|---|
| `participants` | 40 |
| `topics` | string[], up to 8 items × 80 |
| `level` | 40 |
| `format` | 40 |
| `city` | 80 |
| `targetTime` | 40 |
| `budget` | 40 |

### Honeypot

`website` (keep it hidden from people). When it is non-empty, the response is `200 {"ok":true}` and nothing is stored.

## Responses

| Status | Body | When |
|---|---|---|
| 200 | `{"ok":true}` | Stored (or honeypot hit) |
| 400 | `{"ok":false,"error":"..."}` | Body is not valid JSON, or a field has the wrong type |
| 422 | `{"ok":false,"missing":["name","email",...]}` | Required field missing, too long, or invalid. A missing contact lists both `email` and `whatsapp`. |
| 429 | `{"ok":false,"error":"..."}` | Rate limited; `Retry-After` header set |
| 503 | `{"ok":false,"error":"..."}` | Tenant has no user to own website leads |
| 500 | `{"ok":false,"error":"..."}` | Not stored |

Error responses never repeat submitted values.

## What is stored

- **Lead fields.**
  - `name`, `company_name`, `email` (lowercased) and `phone` (normalized WhatsApp);
  - `source_channel = website` and `pipeline_status = new`;
  - `notes`: a readable summary with the need first, then the other answers.
- **`leads.intake_meta`** (JSONB): the form `source`, an HMAC of the client IP (never the IP itself), the user agent, and the raw optional answers.
- **`created_by`.** The tenant's oldest active super admin records the lead. If there is none, the oldest active user who may create leads does. The Leads UI does not show the creator.
