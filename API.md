# Group Chat Backend API

Backend stack: Node.js, Express, TypeScript, Socket.io, MongoDB and Prisma 6.

## Server

The REST API and Socket.io share the same HTTP server.

- Local base URL: `http://localhost:5000`
- REST base path: `/api`

## Authentication

All REST endpoints require a JWT except `POST /api/auth/register` and `POST /api/auth/login`.

Send the token in REST requests:

```http
Authorization: Bearer <JWT>
```

Socket.io clients provide the token during connection:

```js
import { io } from "socket.io-client";

const socket = io("http://localhost:5000", {
  auth: { token: "<JWT>" }
});
```

## REST response format

Successful requests:

```json
{
  "success": true,
  "message": "Description",
  "data": {}
}
```

Failed requests:

```json
{
  "success": false,
  "message": "Reason for failure",
  "errorSources": [
    { "path": "", "message": "Reason for failure" }
  ]
}
```

## Authentication endpoints

### Register

`POST /api/auth/register`

No token required.

Request body:

```json
{
  "name": "Ayesha Rahman",
  "email": "ayesha@example.com",
  "password": "secure-password"
}
```

Creates an account. Password must be at least 6 characters. The response includes the public user profile; it does not include the password.

### Login

`POST /api/auth/login`

No token required.

Request body:

```json
{
  "email": "ayesha@example.com",
  "password": "secure-password"
}
```

Returns `data.token` and the public user profile. Use the token for authenticated REST requests and Socket.io connections.

### Current profile

`GET /api/auth/me`

Requires authentication. Returns the current user's `id`, `name`, `email`, `lastSeen` and `createdAt`.

## Group endpoints

All group endpoints require authentication. Group-specific endpoints also require membership unless the action is an admin action.

### Create a group

`POST /api/groups`

Request body:

```json
{ "name": "Study Group" }
```

The creator becomes the `ADMIN`. The response includes the group's unique `inviteCode`.

### List my groups

`GET /api/groups`

Returns groups the authenticated user belongs to, along with their role in each group.

### Group details and members

`GET /api/groups/:groupId`

Requires group membership. Returns group details and member profiles with their roles.

### Join a group

`POST /api/groups/join`

Request body:

```json
{ "inviteCode": "A1B2C3D4" }
```

Joins the group as a `MEMBER`. Joining creates a system message. Existing members are not added a second time.

### Rename a group

`PATCH /api/groups/:groupId`

Admin only.

Request body:

```json
{ "name": "New Group Name" }
```

### Delete a group

`DELETE /api/groups/:groupId`

Admin only. Deletes the group, its memberships and its messages.

### Leave a group

`POST /api/groups/:groupId/leave`

The current user must be a member. Leaving creates a system message. An admin must transfer the admin role or delete the group before leaving.

### Transfer admin role

`PATCH /api/groups/:groupId/admin`

Current admin only. The target must already be a group member.

Request body:

```json
{ "userId": "target-member-id" }
```

The target becomes the admin and the current admin becomes a regular member.

### Remove a member

`DELETE /api/groups/:groupId/members/:userId`

Admin only. The admin cannot remove themself or another admin. Removal creates a system message, removes the target's connected sockets from the group room, and emits `member:removed`.

### Message history

`GET /api/groups/:groupId/messages?cursor=<messageId>&limit=20`

Requires group membership.

- `limit` defaults to `20`; values are capped at `100`.
- Omit `cursor` to load the latest messages.
- Use the response's `nextCursor` to request the next older page.
- Messages are returned newest first.

Example response data:

```json
{
  "messages": [],
  "nextCursor": "message-id-or-null"
}
```

## Socket.io events

Connect to `http://localhost:5000` with a valid JWT in `auth.token`. Connections without a valid token are rejected.

Every client-to-server event must include an acknowledgement callback. Acknowledgements have one of these shapes:

```json
{ "success": true, "data": {} }
```

```json
{ "success": false, "message": "You are not a member of this group" }
```

### `group:join` — client to server

Payload: `groupId` string.

The server checks membership, then joins this socket to the group room. On a new connection, the server also rejoins the user's group rooms automatically.

```js
socket.emit("group:join", groupId, ack => {
  console.log(ack);
});
```

### `group:leave` — client to server

Payload: `groupId` string.

Leaves the Socket.io room only; the user's group membership is unchanged.

```js
socket.emit("group:leave", groupId, ack => {
  console.log(ack);
});
```

### `message:send` — client to server

Payload:

```json
{
  "groupId": "group-id",
  "content": "Hello everyone!"
}
```

The sender's ID is taken from the verified JWT, never from client input. Empty messages and messages longer than 1,000 characters are rejected. The message is saved before `message:new` is broadcast.

```js
socket.emit(
  "message:send",
  { groupId, content: "Hello everyone!" },
  ack => console.log(ack)
);
```

### `message:new` — server to group room

Emitted after a message is persisted. It contains the saved message and sender profile:

```json
{
  "id": "message-id",
  "groupId": "group-id",
  "senderId": "user-id",
  "content": "Hello everyone!",
  "type": "TEXT",
  "createdAt": "2026-12-06T12:00:00.000Z",
  "sender": {
    "id": "user-id",
    "name": "Ayesha Rahman",
    "email": "ayesha@example.com"
  }
}
```

System messages use `type: "SYSTEM"` and `senderId: "SYSTEM"`.

### `typing:start` — client to server

Payload: `groupId` string. Requires group membership.

### `typing:stop` — client to server

Payload: `groupId` string. Requires group membership.

Example:

```js
socket.emit("typing:start", groupId, ack => console.log(ack));
socket.emit("typing:stop", groupId, ack => console.log(ack));
```

### `typing:update` — server to other sockets in the room

Payload:

```json
{
  "groupId": "group-id",
  "userId": "user-id",
  "isTyping": true
}
```

The typing user does not receive their own update. `isTyping` is `false` when they stop typing.

### `presence:update` — server to group room

Emitted when a group member comes online or their last open connection closes:

```json
{
  "userId": "user-id",
  "isOnline": true,
  "lastSeen": "2026-12-06T12:00:00.000Z"
}
```

Multiple tabs/connections are counted. Closing one connection does not mark the user offline if another is still open.

### `member:removed` — server to group room and removed user

Payload:

```json
{
  "groupId": "group-id",
  "userId": "removed-user-id"
}
```

The removed user's active sockets are removed from the group room so they stop receiving group messages.

## Quick manual test

1. Register two users with `POST /api/auth/register`.
2. Log each user in using `POST /api/auth/login` and keep both returned tokens.
3. Use the first token to create a group with `POST /api/groups`. Save the returned `inviteCode` and group `id`.
4. Use the second token to join with `POST /api/groups/join`.
5. Connect two Socket.io clients to `http://localhost:5000` with their respective tokens.
6. Emit `group:join` for the group, then send `message:send` from one client.
7. Confirm both members receive `message:new`; try `typing:start`, `typing:stop`, and the REST message history endpoint.
