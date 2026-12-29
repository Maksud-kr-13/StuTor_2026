# StuTor attachment Worker

This workspace contains the participant-authorization implementation for the deployed `stutor-attachments-worker`.

The Cloudflare dashboard confirmed the following deployed binding:

| Setting | Value |
|---|---|
| Worker | `stutor-attachments-worker` |
| Active version | `04892638` |
| R2 binding | `R2_BUCKET` |
| R2 bucket | `stutor-attachments` |
| Firebase project | `stutor26-d6ae0` |
| Public hostname | `stutor-attachments-worker.maksudkhan0164official.workers.dev` |

Before deployment, configure a secret containing a Firebase service-account JSON document:

```sh
wrangler secret put FIREBASE_SERVICE_ACCOUNT_JSON
wrangler deploy
```

The Worker verifies Firebase ID tokens and then reads the Firestore `stutorConversations/{conversationId}` document with the server-side credential. Upload and download authorization is denied unless the authenticated UID is listed in `participantUids` and both unique IDs match the conversation ID. The client-provided storage path is never trusted for authorization. It now returns short-lived HMAC-signed Worker URLs for private R2 PUT and GET routes; the download route also validates the message attachment metadata before signing.

The current deployed Worker was not overwritten automatically because Wrangler’s OAuth callback is bound to the sandbox localhost while the approval happened in the user’s connected browser. Deploy from a terminal with Wrangler OAuth/API-token access after setting both `FIREBASE_SERVICE_ACCOUNT_JSON` and `R2_SIGNING_SECRET`.

## D1 chat Worker

The D1 chat Worker is separate from the attachment Worker. Its maintained event-capable source is `../cloudflare/stutor-chat-worker.js`, selected by `chat-wrangler.toml`; `chat-worker-simple.js` is a legacy minimal transport and is no longer the Wrangler entrypoint. The candidate retains authenticated D1 direct/group APIs and adds one-use Firebase-authenticated tickets for a single account inbox WebSocket. D1 stays authoritative: direct/group writes commit first, then opaque recipient-only events are sent through the `CHAT_ROOMS` Durable Object; live fanout is scheduled with `waitUntil` so it does not hold the sender's HTTP acknowledgement. The mobile client refetches only the matching authorized thread and retains its bounded REST fallback.

The verified production chat Worker binding is `CHAT_DB` → D1 database `stutor-chat` (`98fb200e-84f9-4a37-9a34-390b401eef0d`). A read-only metadata check on 30 October 2026 reported zero tables in that database. The maintained Worker now initializes the complete schema additively with `CREATE TABLE IF NOT EXISTS` before authenticated chat routes; it does not drop tables or rows. The first authenticated request after deployment will therefore create the schema in that currently empty D1 database.

The Wrangler config preserves that exact D1 database and declares `CHAT_ROOMS` for direct/inbox arrival events plus `GROUP_PRESENCE` for group typing, with a SQLite-backed class migration. The live Worker currently has neither binding and does not have the inbox socket routes. Before any separate deploy, inspect the Worker’s migration history, preserve all current Firebase settings, verify the two new class bindings and route/WAF behavior, and do not reset the database or run a separate schema reset. The production rollout is a separate, high-impact action; source preparation alone does not deploy it. No production Worker, D1 schema/data, binding, secret, or WAF change is performed by editing this repository.


### Durable Object migration safety
The repository predecessor declared `DirectChatRoomDurableObject` in a `new_classes` migration. The prepared Worker now binds `CHAT_ROOMS` to the distinct `InboxEventsRoomDurableObject` SQLite class instead, so it does not attempt to reuse that old class with a different storage backend. Cloudflare’s legacy migration guidance says a deployed key-value-backed Durable Object cannot be switched to SQLite in place ([Cloudflare Durable Object class migrations](https://developers.cloudflare.com/durable-objects/reference/durable-object-class-migrations-legacy/)). The live applied migration ledger was not confirmed: the authenticated dashboard Settings page showed no Durable Object binding, but its Deployments page timed out. Therefore, the proposed migration array must be reconciled against the live history before any deployment; do not deploy, delete a namespace, or reset migration history while that remains unknown. The Wrangler file intentionally omits a Firebase API-key placeholder; preserve the currently configured key in Cloudflare.
Cloudflare's current class-exports reference further states that a namespace's storage type is immutable once created; changing backends requires deleting and reprovisioning the namespace, which risks data loss ([Durable Object class exports and storage](https://developers.cloudflare.com/durable-objects/reference/durable-objects-migrations/)).


Follow-up browser inspection on 30 October 2026: the Deployments tab loaded and showed active version `82caebad` from the API path, but it did not expose Durable Object migration tags. Worker Settings shows the existing D1 binding and no Durable Object binding; Cloudflare's account Durable Objects inventory reports no Durable Objects found; the deployed Worker source exports no Durable Object class. Together these show no active DO namespace/class in the visible account state, but they do not prove the complete historical migration ledger. The candidate uses fresh SQLite class names and does not convert the repository's legacy class. Keep production deployment gated until the applied migration list is confirmed and the user approves the exact rollout.
