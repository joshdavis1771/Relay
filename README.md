# Relay Inbox

Relay gives a support team one inbox for customer messages. It includes channel filters, search, assignments, tags, internal notes, and conversation resolution. The hosted Sites preview runs with sample conversations. Preview changes are stored in the current browser.

## Run locally

Use Node.js 22 or newer. Run `npm start` in this directory, then open `http://127.0.0.1:3000`. The app starts in demo mode until a channel is configured. Run `npm run check` to check JavaScript syntax.

## Connect real messaging accounts

Copy `.env.example` to `.env` and add the relevant credentials. Restart after making changes. Keep credentials on the server. The Node server supports one shared workspace and stores its data in `relay-data.json` by default. Run one server process per data file and back up that file. To expose the server or accept provider webhooks, use a TLS reverse proxy, configure an HTTPS `RELAY_ORIGIN`, and set a strong `RELAY_PASSWORD`. The UI uses a shared login and a fixed team roster. Individual logins and multiple companies on one server require additional work.

### Gmail

Enable the Gmail API in your Google Cloud project. Create an OAuth client and authorize the business mailbox with the `gmail.readonly` and `gmail.send` scopes. Set the client ID, client secret, mailbox address, and offline refresh token in `.env`.

Relay polls the latest 35 Inbox threads every minute. You can also click Sync channels in the inbox. Replies use the original Gmail thread and the sender or Reply-To address. The inbox displays plain text, or the provider snippet when the email has no accessible plain-text body.

### Facebook Messenger and Instagram

Set up a Meta developer app with the appropriate messaging permissions. Use a Page access token for Messenger and an Instagram Login access token for an Instagram professional account. Fill in each channel's ID, access token, Meta app secret, and a randomly generated verification token. Set `META_GRAPH_VERSION` to the version configured for the app.

Subscribe to message events with the following HTTPS callback paths.

| Channel | Callback |
| --- | --- |
| Facebook Messenger | `/webhooks/meta/facebook` |
| Instagram | `/webhooks/meta/instagram` |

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

When an agent clicks Send reply, Relay POSTs JSON with `channel`, `threadId`, `recipient`, `text`, and a `requestId` to the configured HTTPS `replyUrl`. It forwards the shared secret as a bearer token and sends the request ID as an `Idempotency-Key` header. The bridge should verify the token, reuse the result for a duplicate request ID, send via its provider, and respond with `{"ok":true,"messageId":"provider-reply-id"}` after the provider accepts the message. Confirm ambiguous outcomes in the provider before resending.

TikTok requires Business Messaging API access for the business account. Each provider must support receiving messages and replying through its API. The static Sites demo has no access to these credentials or live messages.
