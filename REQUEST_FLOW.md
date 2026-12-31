# How Requests Flow in This Project

This project is a **NestJS monorepo** containing **3 separate applications** that run as **3 independent processes** and communicate over the network:

| App | Folder | Role | Protocol | Default Address |
| --- | --- | --- | --- | --- |
| `api-gateway` | `apps/api-gateway` | HTTP entry point for clients | HTTP (Express) | `http://localhost:3000` |
| `auth-service` | `apps/auth-service` | Registration, login, token validation | TCP microservice | `127.0.0.1:3001` |
| `users-service` | `apps/users-service` | User CRUD | TCP microservice | `127.0.0.1:3002` |

> **Key idea:** Only `api-gateway` speaks HTTP. `auth-service` and `users-service` are **TCP microservices** — you cannot call them with a browser, Postman, or `app.http` directly. Every HTTP request goes through `api-gateway`, which forwards it to the right microservice using a **message pattern**.

---

## 1. High-Level Architecture

```
                        HTTP (JSON)
  Client (app.http, Postman, browser)
            |
            |  http://localhost:3000/...
            v
  +---------------------------------------------------+
  |  api-gateway  (HTTP server, port 3000)             |
  |                                                   |
  |  ApiGatewayController  (@Get, @Post, ...)          |
  |            |                                      |
  |  ApiGatewayService     (forward(...) helper)      |
  |            |                                      |
  |  ClientProxy (AUTH_SERVICE / USERS_SERVICE)        |
  +---------------------------------------------------+
         |                                |
         | TCP + message pattern          | TCP + message pattern
         | e.g. "auth.login"              | e.g. "users.create"
         v                                v
  +---------------------------+  +---------------------------+
  | auth-service              |  | users-service             |
  | TCP listener :3001        |  | TCP listener :3002        |
  |                           |  |                           |
  | Controller                |  | Controller                |
  | (@MessagePattern)         |  | (@MessagePattern)         |
  |      |                    |  |      |                    |
  | Service (in-memory Map)   |  | Service (in-memory Map)   |
  +---------------------------+  +---------------------------+
```

---

## 2. How Each Process Starts

### `api-gateway` (HTTP server)
`apps/api-gateway/src/main.ts`:
1. Calls `NestFactory.create(ApiGatewayModule)` — creates a normal HTTP application.
2. Reads `API_GATEWAY_PORT` from `ConfigService` (default `3000`, see `libs/common/config/env.validation.ts`).
3. Calls `app.listen(3000)` — now it accepts HTTP requests.

In `apps/api-gateway/src/api-gateway.module.ts`, two TCP clients are registered:

```ts
ClientsModule.registerAsync([
  {
    name: AUTH_SERVICE,   // injection token: 'AUTH_SERVICE'
    // connects to AUTH_SERVICE_HOST (127.0.0.1), AUTH_SERVICE_PORT (3001)
    transport: Transport.TCP, ...
  },
  {
    name: USERS_SERVICE,  // injection token: 'USERS_SERVICE'
    // connects to USERS_SERVICE_HOST (127.0.0.1), USERS_SERVICE_PORT (3002)
    transport: Transport.TCP, ...
  },
])
```

These register two `ClientProxy` instances that `ApiGatewayService` injects via `@Inject(AUTH_SERVICE)` and `@Inject(USERS_SERVICE)`.

### `auth-service` and `users-service` (TCP microservices)
`apps/auth-service/src/main.ts` (and similarly `users-service`):
1. Calls `NestFactory.createMicroservice(AuthServiceModule, { transport: Transport.TCP, options: { host, port } })`.
2. Binds a raw TCP socket on port `3001` (`auth-service`) or `3002` (`users-service`).
3. Calls `app.listen()` — waits for **TCP messages**, not HTTP requests.

---

## 3. Lifecycle of One Request (Step by Step)

Let's trace what happens when you send:

```http
POST http://localhost:3000/users
Content-Type: application/json

{
  "username": "alice",
  "email": "alice@example.com"
}
```

### Step 1 — HTTP routing in the gateway
Nest's HTTP router matches `POST /users` to `@Post('users')` in `ApiGatewayController` (`apps/api-gateway/src/api-gateway.controller.ts:44`):

```ts
@Post('users')
createUser(@Body() dto: CreateUserDto) {
  return this.apiGatewayService.createUser(dto);
}
```

Nest parses the JSON body and passes it to `dto`.

### Step 2 — Gateway service delegates to `ClientProxy`
`ApiGatewayService.createUser` (`apps/api-gateway/src/api-gateway.service.ts:57`) calls:

```ts
this.forward(this.usersClient, USERS_PATTERNS.CREATE, dto)
// USERS_PATTERNS.CREATE === 'users.create'
```

Inside `forward`:

```ts
client.send<T>(pattern, payload).pipe(timeout(5000))
```

- `client.send('users.create', dto)` packages `{ pattern: 'users.create', data: dto }` and writes it to the TCP connection to `users-service` (`127.0.0.1:3002`).
- `client.send()` returns a **cold RxJS Observable** — nothing is sent until something subscribes.
- `firstValueFrom(...)` subscribes, waits for **one response**, and turns it into a `Promise` that `async/await` and Nest's HTTP layer understand.
- `timeout(5000)` gives up after **5 seconds** if the microservice never replies.

### Step 3 — Microservice receives the TCP message
In `users-service`, Nest's TCP transport deserializes the packet, looks at the pattern `'users.create'`, and finds the matching handler in `apps/users-service/src/users-service.controller.ts:25`:

```ts
@MessagePattern(USERS_PATTERNS.CREATE) // 'users.create'
create(@Payload() dto: CreateUserDto) {
  return this.usersServiceService.create(dto);
}
```

- `@MessagePattern(...)` plays the same role as `@Post(...)` / `@Get(...)`, but for TCP messages instead of HTTP URLs.
- `@Payload()` extracts the `data` field of the message — i.e., the `dto` the gateway sent.

### Step 4 — Business logic runs
`UsersServiceService.create` (`apps/users-service/src/users-service.service.ts:26`):
1. Checks `username` and `email` are present (if not, throws `RpcException` with `statusCode: 400`).
2. Builds a `User` with `randomUUID()` and `createdAt`.
3. Saves it in the in-memory `Map<string, User>`.
4. Returns the `User` object.

### Step 5 — Response travels back
1. The `User` object is serialized onto the TCP connection back to `api-gateway`.
2. `client.send()` emits that object; `firstValueFrom` resolves with it.
3. `ApiGatewayService.createUser` returns it to `ApiGatewayController`.
4. Nest serializes the object to **JSON** and sends HTTP `200 OK` (or `201 Created` by default for `@Post`) back to the client.

```
Client                Gateway                 Users Service
  |  POST /users        |                         |
  |-------------------> |                         |
  |                     |  TCP send               |
  |                     |  pattern='users.create' |
  |                     |  data={username,email}  |
  |                     |------------------------>|
  |                     |                         | Map.set(id, user)
  |                     |      TCP response       |
  |                     |        (User object)    |
  |                     |<------------------------|
  |  HTTP 201 + JSON    |                         |
  |<------------------- |                         |
```

---

## 4. Complete Endpoint Mapping

Every route in `ApiGatewayController` maps to one (or two) microservice message patterns:

### System
| HTTP Request | Gateway Method | Pattern | Microservice Handler | Payload Sent |
| --- | --- | --- | --- | --- |
| `GET /` | `getHello()` | *(none — handled locally)* | Returns `'Hello World!'` | — |
| `GET /health` | `getHealth()` | `auth.hello` **and** `users.hello` (in parallel via `Promise.all`) | `AuthServiceController.getHello` + `UsersServiceController.getHello` | none |

`GET /health` is a **fan-out**: it calls both microservices at the same time and merges their replies:

```json
{
  "gateway": "Hello World!",
  "auth": "Hello from Auth Service!",
  "users": "Hello from Users Service!"
}
```

If either microservice is down, `getHealth()` fails (returns `503`) because `Promise.all` rejects if any promise rejects.

### Auth (forwarded to `auth-service` on TCP 3001)
| HTTP Request | Gateway Method | Message Pattern | Payload Sent (`data`) | Handler Receives |
| --- | --- | --- | --- | --- |
| `POST /auth/register` | `register(dto)` | `auth.register` | `RegisterDto` (`{ username, email, password }`) | `@Payload() dto: RegisterDto` |
| `POST /auth/login` | `login(dto)` | `auth.login` | `LoginDto` (`{ username, password }`) | `@Payload() dto: LoginDto` |
| `GET /auth/validate?token=...` | `validate(token)` | `auth.validate` | raw string `token` | `@Payload() token: string` |

Notice `validate`: the HTTP parameter comes from `@Query('token')`, then is sent **as a bare string** over TCP (not wrapped in `{ token }`), so the microservice uses `@Payload() token: string`.

### Users (forwarded to `users-service` on TCP 3002)
| HTTP Request | Gateway Method | Message Pattern | Payload Sent (`data`) | Handler Receives |
| --- | --- | --- | --- | --- |
| `GET /users` | `findAllUsers()` | `users.find_all` | *(none)* | `findAll()` |
| `GET /users/:id` | `findUser(id)` | `users.find_one` | raw string `id` | `@Payload() id: string` |
| `POST /users` | `createUser(dto)` | `users.create` | `CreateUserDto` (`{ username, email }`) | `@Payload() dto: CreateUserDto` |
| `PATCH /users/:id` | `updateUser(id, dto)` | `users.update` | `{ id, dto }` object | `@Payload() payload: { id: string; dto: UpdateUserDto }` |
| `DELETE /users/:id` | `removeUser(id)` | `users.remove` | raw string `id` | `@Payload() id: string` |

Notice `updateUser`: URL `:id` and JSON body `dto` come from two different HTTP places, so the gateway packs them into **one object** `{ id, dto }` (because a TCP message has only one payload). The microservice then unpacks them: `this.usersServiceService.update(payload.id, payload.dto)`.

---

## 5. How Errors Travel Back

Microservices don't have HTTP responses, so they throw **`RpcException`** instead of `HttpException`:

```ts
// In users-service or auth-service
throw new RpcException({
  statusCode: 404,
  message: `User ${id} not found`,
});
```

On the gateway side, `ApiGatewayService.forward()` (`apps/api-gateway/src/api-gateway.service.ts:69`) handles all failures in one place:

1. **Microservice threw `RpcException` with a `statusCode`** (e.g. `400`, `401`, `404`, `409`):
   - Gateway catches the error, sees `rpcError.statusCode`, and throws `new HttpException({ statusCode, message, error }, statusCode)`.
   - Client receives that exact HTTP status code and a JSON error body.

2. **Anything else** (microservice process not running, TCP connection refused, network error, or 5-second timeout):
   - `rpcError.statusCode` is undefined.
   - Gateway throws `HttpException(message || 'Microservice unavailable', 503)`.
   - Client receives **HTTP 503 Service Unavailable**.

---

## 6. Shared Code (`@app/common`)

Imports like `import { ... } from '@app/common'` resolve to `libs/common/index.ts` via `paths` in `tsconfig.json`:

| Export | File | Purpose |
| --- | --- | --- |
| `appConfigModule` | `libs/common/config/config.module.ts` | Global `ConfigModule.forRoot` with Joi env validation. Loads `.env`. |
| `AUTH_SERVICE`, `USERS_SERVICE` | `libs/common/constants/message-patterns.ts` | Injection tokens for the gateway's `ClientProxy` instances. |
| `AUTH_PATTERNS`, `USERS_PATTERNS` | `libs/common/constants/message-patterns.ts` | Shared string constants so gateway and microservices never mistype a pattern name. |
| `User`, `RegisterDto`, `LoginDto`, etc. | `libs/common/interfaces/index.ts` | TypeScript **interfaces** describing request/response shapes. |

> **Important:** These DTOs are TypeScript **interfaces**, not classes, and there is **no `ValidationPipe`** configured in `main.ts`. That means request bodies are **not** automatically validated or stripped by Nest. Validation only happens where developers wrote manual `if` checks inside the services.

---

## 7. Things That Surprise People

1. **Two separate in-memory databases.**
   - `AuthServiceService` stores accounts in its own `Map` inside `auth-service`.
   - `UsersServiceService` stores users in a **different** `Map` inside `users-service`.
   - Calling `POST /auth/register` creates an account in `auth-service` **only**. It will not appear in `GET /users`.
   - All data is lost when a service restarts.

2. **Tokens are simple UUIDs, not JWTs.**
   - `login` / `register` return `{ accessToken: "<uuid>", user: {...} }`.
   - `auth-service` keeps a `tokens` Map (`token -> userId`) in memory.
   - Validate a token with `GET /auth/validate?token=<uuid>` (query parameter, not `Authorization: Bearer` header).

3. **Users endpoints are not protected.**
   - `GET /users`, `POST /users`, etc. have no auth guard and do not call `auth.validate`. Anyone can call them while the gateway is running.

4. **All 3 processes must be running.**
   - Only starting `api-gateway` lets it boot and serve `GET /` and `POST /auth/login`... which will return **503** because nothing is listening on TCP `3001`.

---

## 8. Running and Testing Locally

Open **3 terminals** in the project root:

```bash
# Terminal 1 - HTTP gateway on :3000
npm run start:gateway

# Terminal 2 - Auth TCP microservice on :3001
npm run start:auth

# Terminal 3 - Users TCP microservice on :3002
npm run start:users
```

(Use `npm run start:dev:gateway`, `start:dev:auth`, `start:dev:users` for watch mode.)

Then open **`app.http`** in the root and run requests with the VS Code REST Client extension. All requests go to `http://localhost:3000` and flow through the gateway to the TCP microservices.
