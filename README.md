# Group Chat Backend

Real-time group chat backend built with Node.js, Express, TypeScript, Socket.io, MongoDB and Prisma 6.

See [API.md](./API.md) for the full REST API and Socket.io event documentation.

## Setup

1. Install dependencies:
   ```bash
   pnpm install
   ```
2. Create a MongoDB Atlas database or a local MongoDB replica set.
3. Copy `.env.example` to `.env` and fill in the values.
4. Generate Prisma and create the models:
   ```bash
   pnpm prisma generate
   pnpm prisma db push
   ```
5. Start the server:
   ```bash
   pnpm dev
   ```

The REST API and Socket.io server run on the same port (`PORT`, default `5000`).

## REST API

All routes except register and login require `Authorization: Bearer <token>`.

- `POST /api/auth/register` - body: `{ name, email, password }`
- `POST /api/auth/login` - body: `{ email, password }`
- `GET /api/auth/me`
- `POST /api/groups` - body: `{ name }`
- `GET /api/groups`
- `GET /api/groups/:groupId`
- `POST /api/groups/join` - body: `{ inviteCode }`
- `PATCH /api/groups/:groupId` - body: `{ name }`
- `DELETE /api/groups/:groupId`
- `POST /api/groups/:groupId/leave`
- `PATCH /api/groups/:groupId/admin` - body: `{ userId }`
- `DELETE /api/groups/:groupId/members/:userId`
- `GET /api/groups/:groupId/messages?cursor=&limit=20`

## Socket.io events

Connect with:

```js
io("http://localhost:5000", { auth: { token } })
```

Client acknowledgements are required for every client event:

- `group:join` payload: `groupId`
- `group:leave` payload: `groupId`
- `message:send` payload: `{ groupId, content }`
- `typing:start` payload: `groupId`
- `typing:stop` payload: `groupId`

Server events:

- `message:new`
- `typing:update`
- `presence:update`
- `member:removed`

All acknowledgement failures use:

```json
{ "success": false, "message": "Error description" }
```
