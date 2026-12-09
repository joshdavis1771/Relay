# Relay Inbox

Relay gives a support team one inbox for customer messages. The interface uses React and TypeScript. A Node.js server handles providers and stores live workspace data in Supabase Postgres. SQL migrations live in `supabase/migrations` and are versioned with the application in Git.

## Run locally

Use Node.js 22.12+ or 24+. From the repository root, run these commands and open `http://127.0.0.1:3000`.

```sh
npm ci
npm run build
npm start
```

For frontend development, keep the Node server running and use `npm run dev` in a second terminal. Vite proxies API requests to Node on port 3000. Vite generates `dist/` from `src/`, `index.html`, and `public/`.

The local and hosted demos use sample conversations and store your changes in the current browser. They do not require a cloud account.

## Code layout

| Location                                                                  | Responsibility                                                                      |
| ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `src/App.tsx`, `src/Inbox.tsx`, `src/Conversation.tsx`, `src/Dialogs.tsx` | Inbox layout, conversation view, and dialogs                                        |
| `src/useWorkspace.ts`, `src/useDeviceAlerts.ts`, `src/lib/`               | Demo and live state, API requests, browser preferences, and device alerts           |
| `src/sampleThreads.ts`, `shared/data.mjs`                                 | Demo conversations and the shared channel and team definitions                      |
| `server.mjs`, `server/`                                                   | HTTP routes, conversation changes, webhook validation, and assignment notifications |
| `providers.mjs`, `push.mjs`, `public/push-worker.js`                      | Messaging integrations and browser push delivery                                    |
| `storage.mjs`, `supabase/migrations/`                                     | Local JSON storage, Supabase storage, and the database schema                       |
| `test/`                                                                   | React, HTTP API, provider, browser push, and database regression tests              |

Incoming provider messages enter through a webhook or Gmail sync. The conversation service deduplicates them before saving. When a teammate is assigned, Relay saves the assignment and the in-app alert together, then attempts push delivery to that teammate's subscribed devices.

Run `npm run check` for TypeScript and JavaScript syntax checks and `npm run format:check` to verify formatting. Use `npm run format` to apply the repository's Prettier settings.

Run `npm test` for the regression suite. It starts temporary HTTP servers on localhost, runs the SQL migration against embedded Postgres, and mocks provider and push responses. The React tests use a simulated DOM. Everything runs with disposable data and without real account credentials.

## Set up Supabase

1. Create a Supabase project and apply the SQL file in `supabase/migrations` with the Supabase CLI or SQL Editor.
2. Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in the Node server’s `.env`. The service-role key stays on the server. Database functions and tables are inaccessible to the public client roles.
3. Start the Node server. Set `RELAY_LIVE=1` to open a live workspace before connecting any channels. If you have an existing `relay-data.json`, keep a backup, point `RELAY_DATA` at it, and set `RELAY_IMPORT_FILE=1` for the first start against an empty database. Relay leaves the local file intact.

Run one Node process per Supabase project. Workspace changes, conversation metadata, delivery attempts, and notification records are saved in one SQL transaction. The server can still use the local data file for development when Supabase is unconfigured.

## Install on a phone

Open the hosted Relay HTTPS address on the phone. The local `127.0.0.1` address works only on the computer running the server.

- **iPhone** — Open Relay in Safari, choose Share → Add to Home Screen, turn on Open as Web App if shown, and tap Add.
- **Android** — Open Relay in Chrome, open the three-dot menu, and choose Install app or Add to Home screen.

Launch Relay from its icon to open the inbox in its own window. The hosted Sites demo uses sample conversations. For real messages, use the same HTTPS address that hosts your live Relay server. The live inbox needs a network connection.

## Connect real messaging accounts

Copy `.env.example` to `.env` and add the relevant credentials. Restart after making changes. Keep credentials on the server. To expose Relay or accept provider webhooks, use a TLS reverse proxy, configure an HTTPS `RELAY_ORIGIN`, and set a strong `RELAY_PASSWORD` or individual team passwords. Relay uses a fixed team roster. The workspace login maps to Alex, and you can configure individual team sign-ins for notifications.

### Gmail

Enable the Gmail API in your Google Cloud project. Create an OAuth client and authorize the business mailbox with the `gmail.readonly` and `gmail.send` scopes. Set the client ID, client secret, mailbox address, and offline refresh token in `.env`.

Relay polls the latest 35 Inbox threads every minute. You can also click Sync channels in the inbox. Replies use the original Gmail thread and the sender or Reply-To address. The inbox displays plain text, or the provider snippet when the email has no accessible plain-text body.

### Assignment notifications

When a conversation changes assignee, Relay adds an unread alert to that teammate’s **Notifications** bell. Selecting the same teammate again or unassigning the conversation creates no alert. Clicking an alert opens the conversation and marks the alert as read.

Set `RELAY_TEAM_PASSWORDS` to a JSON object of team IDs and unique passwords. Use `alex`, `sam`, and `jordan` as the usernames for team sign-ins. The existing `RELAY_USER` and `RELAY_PASSWORD` continue to open Alex’s account. The fixed roster shares the same inbox and each sign-in has its own notifications.

To enable device alerts, run `npx web-push generate-vapid-keys` after installing the dependencies. Set `RELAY_VAPID_PUBLIC_KEY`, `RELAY_VAPID_PRIVATE_KEY`, and `RELAY_VAPID_SUBJECT` in `.env`, along with the live HTTPS `RELAY_ORIGIN`. Each teammate signs in and selects **Notifications → Enable device alerts** on the device they want to register. On iPhone, open the copy of Relay installed on the Home Screen before enabling alerts. Push payloads contain an opaque notification ID and no customer details. The alert remains in Relay’s notification list if the push service is unavailable.

In the hosted demo, assign a sample conversation, open **Notifications**, and select the assignee in **Preview as teammate**. Demo notifications stay in the current browser.

### Facebook Messenger and Instagram

Set up a Meta developer app with the appropriate messaging permissions. Use a Page access token for Messenger and an Instagram Login access token for an Instagram professional account. Fill in each channel's ID, access token, Meta app secret, and a randomly generated verification token. Set `META_GRAPH_VERSION` to the version configured for the app.

Subscribe to message events with the following HTTPS callback paths.

| Channel            | Callback                   |
| ------------------ | -------------------------- |
| Facebook Messenger | `/webhooks/meta/facebook`  |
| Instagram          | `/webhooks/meta/instagram` |

Relay verifies Meta signatures and imports new incoming direct messages after subscription. Provider permissions and reply windows apply. Attachments appear as placeholders.

### TikTok, WhatsApp, SMS, website chat, and other channels

Use a webhook bridge with your approved provider API. Define the channel in `RELAY_BRIDGES`, following the example in `.env.example`. Use the built-in IDs `tiktok`, `whatsapp`, and `email` to route those channel types through the bridge. Choose a unique ID such as `website` for a new channel.

The bridge forwards incoming messages to `POST /webhooks/bridge/<channel>` with `Authorization: Bearer <secret>` and a JSON body. Use stable provider identifiers for the conversation, message, and reply recipient.

```json
{
  "threadId": "provider-thread-123",
  "messageId": "provider-message-456",
  "recipient": "provider-customer-789",
  "name": "Taylor Brooks",
  "text": "Could you help with my order?",
  "handle": "@taylor",
  "timestamp": 1796500000000
}
```

`handle`, `subject`, and `timestamp` are optional. Use epoch milliseconds for timestamps. Relay returns `{"received":true}` for a new message and `{"received":false}` for a duplicate.

When an agent clicks **Send**, Relay POSTs JSON with `channel`, `threadId`, `recipient`, `text`, and a `requestId` to the configured HTTPS `replyUrl`. It forwards the shared secret as a bearer token and sends the request ID as an `Idempotency-Key` header. The bridge should verify the token, reuse the result for a duplicate request ID, send via its provider, and respond with `{"ok":true,"messageId":"provider-reply-id"}` after the provider accepts the message. Confirm ambiguous outcomes in the provider before resending.

TikTok requires Business Messaging API access for the business account. Each provider must support receiving messages and replying through its API. The static Sites demo has no access to these credentials or live messages.
