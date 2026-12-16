# Notell Message Service

Independent Go service for realtime messaging and group calling.

## Features

- Direct and group conversations
- Persistent PostgreSQL messages
- Authenticated WebSocket transport
- Instant message delivery to connected members
- Typing indicators
- Read receipts
- Client message IDs for optimistic UI/deduplication foundations
- Group call rooms through LiveKit
- Short-lived LiveKit participant tokens
- Health/readiness endpoints

## Runtime

- Go 1.27.1
- PostgreSQL
- Gin
- Gorilla WebSocket
- LiveKit Server SDK
- No Docker/Kubernetes

## Environment

```text
PORT=10000
APP_ENV=production
DATABASE_URL=<independent PostgreSQL URL>
JWT_SECRET=<same auth signing secret as Notell>
FRONTEND_URL=https://notell-web.onrender.com
LIVEKIT_URL=wss://<project>.livekit.cloud
LIVEKIT_API_KEY=<server key>
LIVEKIT_API_SECRET=<server secret>
REDIS_URL=redis://<internal-key-value-host>:6379
```

In production, `REDIS_URL` points to the private Render Key Value (Valkey) instance.
All message-service instances subscribe to the same `notell:message:events`
channel, so messages, read receipts, typing indicators, and call events are
broadcast to sockets connected to any instance. PostgreSQL remains the durable
source of truth; Pub/Sub is only the low-latency live-event transport. Clients
recover missed messages from the authenticated PostgreSQL-backed history API
after reconnecting. The Key Value instance is intentionally configured without
persistence because it stores no authoritative message data. For local
development, omit `REDIS_URL` to use the single-process in-memory hub; this
fallback is rejected in production.

LiveKit is an external realtime media provider. The Message service owns conversation/call authorization and issues short-lived room tokens; it does not own the media transport.

## API

```text
GET  /health
GET  /ready
POST /v1/conversations
GET  /v1/conversations
GET  /v1/conversations/:id/messages?limit=50&before=<messageId>
GET  /v1/conversations/:id/messages?limit=100&after=<messageId>
POST /v1/conversations/:id/delivered-through (messageId, deviceId)
POST /v1/ws-ticket/:conversationId (deviceId)
POST /v1/conversations/:id/read
GET  /v1/ws/:conversationId
POST /v1/conversations/:id/calls
POST /v1/calls/:id/token
```

WebSocket client messages:

```json
{"type":"message","body":"hello","clientId":"local-id"}
{"type":"typing"}
{"type":"stop_typing"}
{"type":"read","messageId":"..."}
```

After a message is committed to PostgreSQL, the sender receives a `message_ack`
event containing the persisted message and its `clientId`. Other connected
conversation members receive the `message` event. A client should treat the
acknowledgement as confirmation of persistence, not proof that every recipient
device has displayed the message. Reuse the same `clientId` when retrying a
send so the unique idempotency constraint can prevent duplicate records.

```json
{"type":"message_ack","clientId":"local-id","message":{"id":"...","clientId":"local-id"}}
```

## Offline recovery and delivery state

The history endpoint supports keyset pagination in both directions. Use `before`
for older history and `after` with the last locally known message ID to recover
messages created while disconnected. `after` returns messages in ascending order
and includes `nextAfter` and `hasMore` for page-by-page catch-up. The frontend
runs catch-up on socket reconnect and immediately after the socket opens to
close the gap between HTTP synchronization and WebSocket connection.

Recipients record a durable per-user delivery receipt with
`POST /v1/conversations/:id/delivered-through`. This is separate from the read
receipt. Message history includes `deliveredAt` and `readAt` when available,
so senders can restore delivery/read status after reconnecting. Delivery means
the recipient client fetched and processed the message; it does not prove that
a person noticed or read it.

### Multi-device identity

The frontend creates a random browser installation ID and stores it in
`localStorage` under `notell.message.deviceId`. It sends that ID when requesting
a one-time WebSocket ticket. The service registers the `(user_id, device_id)`
pair, binds the ID to the ticket, and returns it in the WebSocket `connected`
event. Delivery acknowledgements include the same device ID and are persisted
in `device_delivery_receipts` with a unique `(message_id, user_id, device_id)`
key. Message history reports the number of recipient devices that have received
each message. Different browsers or browser profiles register as different
devices; clearing site storage creates a new device identity. This is a browser
installation identity, not a hardware fingerprint or a push-notification token.

The service is independently deployable and must not import Notell backend packages or share its database schema with the core application.


## Browser device management

Authenticated device-management endpoints are available under `/v1`:

- `GET /devices?currentDeviceId=<device-id>` lists active browser devices for the signed-in account. The response includes `deviceId`, `lastSeenAt`, and a `current` flag.
- `DELETE /devices/:deviceId` revokes an active device owned by the signed-in account. Revocation invalidates pending WebSocket tickets and closes currently connected sockets for that device.
- Revoked device records are retained with `revoked_at` so an old browser installation cannot silently re-register itself. Clearing that browser's Notell device storage creates a new device identity; this should only be done when the user intends to register it as a new device.
- Revocation does not delete historical messages or delivery receipts.

The device ID is a browser-installation identifier, not a hardware identity. It must never be treated as a substitute for account authentication. Revoking a messaging device disconnects it from this message service; it does not sign the user out of the main Notell application or revoke credentials in other services.
