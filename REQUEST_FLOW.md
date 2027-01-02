# How Requests Flow in This Project

This project is a **NestJS monorepo** containing **3 separate applications** that run as **3 independent processes** and communicate over the network:

| App | Folder | Role | Protocol | Default Address | PostgreSQL Database |
| --- | --- | --- | --- | --- | --- |
| `api-gateway` | `apps/api-gateway` | HTTP entry point for clients | HTTP (Express) | `http://localhost:3000` | *(none — never touches SQL)* |
| `auth-service` | `apps/auth-service` | Registration, login, token validation | TCP microservice | `127.0.0.1:3001` | `auth_db` (table `accounts`) |
| `users-service` | `apps/users-service` | User CRUD | TCP microservice | `127.0.0.1:3002` | `users_db` (table `users`) |

> **Key ideas:**
> - Only `api-gateway` speaks HTTP. `auth-service` and `users-service` are **TCP microservices** — you cannot call them with a browser, Postman, or `app.http` directly.
> - **SQL runs only inside each owning microservice** using **TypeORM `Repository`** methods and **`QueryBuilder` with named parameters (`:param`)**. The gateway never executes SQL.
> - Each microservice has its **own PostgreSQL database** (`auth_db` vs `users_db`) on the same local Postgres instance (`localhost:5437`, started via `docker compose up -d`). Both are isolated from other projects' databases on ports `5432`/`5434`/`5436`.
> - Inputs are validated with **class-based DTOs (`class-validator`) + `ValidationPipe`** at **both** boundaries: the HTTP gateway **and** the TCP microservices.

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
  |  CsrfGuard (global APP_GUARD -> 403 cross-site)    |
  |  AuthGuard (@UseGuards -> 401 missing/bad session) |
  |  ValidationPipe (HTTP -> BadRequestException 400) |
  |  ApiGatewayController  (@Get, @Post, @Param, ...) |
  |            |                                      |
  |  ApiGatewayService     (forward(...) helper)      |
  |            |                                      |
  |  ClientProxy (AUTH_SERVICE / USERS_SERVICE)        |
  +---------------------------------------------------+
         |                                |
         | TCP + message pattern          | TCP + message pattern
         | e.g. "auth.login"              | e.g. "users.create"
         v                                v
  +-----------------------------+  +-----------------------------+
  | auth-service                |  | users-service               |
  | TCP listener :3001          |  | TCP listener :3002          |
  | ValidationPipe (RPC ->      |  | ValidationPipe (RPC ->      |
  |   RpcException 400)         |  |   RpcException 400)         |
  | Controller (@MessagePattern)|  | Controller (@MessagePattern)|
  | Service                     |  | Service                     |
  | Repository<AccountEntity>   |  | Repository<UserEntity>      |
  | Parameterized QueryBuilder  |  | Parameterized QueryBuilder  |
  |          |                  |  |          |                  |
  |          v                  |  |          v                  |
  |   PostgreSQL `auth_db`      |  |   PostgreSQL `users_db`     |
  +-----------------------------+  +-----------------------------+
                  (both on Docker Postgres container `senior-dev-ms-postgres`, host port 5437)
```

---

## 2. How Each Process Starts

### Prerequisite: PostgreSQL
Run once (or whenever Docker Desktop restarts):
```bash
docker compose up -d
```
`docker-compose.yml` starts `senior-dev-ms-postgres` (`postgres:16-alpine`) on **host port `5437`**, creates `auth_db` automatically, and runs `docker/postgres/init/01-create-users-db.sql` on first init to create `users_db`.
Compose project name is explicitly `senior-dev-ms` so it never collides with compose projects from other branches in this folder.

### `api-gateway` (HTTP server)
`apps/api-gateway/src/main.ts`:
1. `NestFactory.create(ApiGatewayModule)` — creates the HTTP app.
2. `app.useGlobalPipes(createHttpValidationPipe())` — validates all `@Body()`, `@Query()`, and `@Param()` DTOs.
3. `app.enableCors(buildCorsOptions(...))` — dev/prod CORS rules from `CORS_ORIGINS`.
4. `app.listen(API_GATEWAY_PORT)` — default `3000` (note `.env` `PORT=3100` is **not** read by the gateway; it uses `API_GATEWAY_PORT`).

`api-gateway.module.ts` registers two TCP `ClientProxy` providers (`AUTH_SERVICE` on `3001`, `USERS_SERVICE` on `3002`) via `ClientsModule.registerAsync` and registers `CsrfGuard` globally via `{ provide: APP_GUARD, useClass: CsrfGuard }`. It does **not** import TypeORM.

### `auth-service` and `users-service` (TCP microservices)
Each service's `main.ts`:
1. `NestFactory.createMicroservice(..., { transport: Transport.TCP, options: { host, port } })`.
2. `app.useGlobalPipes(createRpcValidationPipe())` — validates every `@Payload()` DTO on TCP messages. **Uses `exceptionFactory` returning `RpcException({ statusCode: 400, ... })`** (critical — see section 5).
3. `app.listen()` — listens for TCP messages, not HTTP.

Each service's module imports:
- `TypeOrmModule.forRootAsync(...)` — PostgreSQL connection config from `AUTH_DB_*` / `USERS_DB_*` env vars (`synchronize: true` only when `NODE_ENV !== 'production'`; use migrations in production).
- `TypeOrmModule.forFeature([UserEntity])` (or `[AccountEntity]`) — registers `Repository<UserEntity>` / `Repository<AccountEntity>` for `@InjectRepository(...)`.

---

## 3. Lifecycle of One Request (Step by Step)

```http
POST http://localhost:3000/users
Content-Type: application/json
Cookie: access_token=<valid-uuid-token>

{
  "username": "alice",
  "email": "alice@example.com"
}
```

> **Nest request order:** Middleware -> **Guards** (global `CsrfGuard` first, then route `@UseGuards(AuthGuard)`) -> **Pipes** (`ValidationPipe`) -> Controller. Because guards run before pipes, an unauthenticated request with an invalid body gets **401**, not 400.

### Step 0 — CSRF check (`CsrfGuard`, global)
For non-safe methods (`POST`, `PUT`, `PATCH`, `DELETE`), rejects cross-site requests with **HTTP 403** (`Sec-Fetch-Site: cross-site` or disallowed `Origin`) **before any token validation or DTO work runs**. Safe methods (`GET`, `HEAD`, `OPTIONS`) pass straight through.

### Step 0b — Authentication (`AuthGuard` on `/users/*` and `/auth/validate`)
Extracts token from `Cookie: access_token=...` (fallback `Authorization: Bearer ...`, or `?token=` query) and calls `auth.validate` over TCP.
- No token -> **401 Unauthorized**.
- Token unknown/revoked -> **401** (from `auth-service` RPC `401`).
- Token valid -> sets `req.user` and continues to validation pipe.

### Step 1 — HTTP validation + routing in the gateway
1. Global HTTP `ValidationPipe` (`whitelist: true`, `forbidNonWhitelisted: true`, `transform: true`, `enableImplicitConversion: false`) transforms the JSON body into a `CreateUserDto` **class instance** and runs `class-validator` rules (`@IsString()`, `@MinLength(3)`, `@Matches(/^[a-zA-Z0-9_]+$/)`, `@IsEmail()`, ...).
2. If validation fails (bad email, SQL injection characters in `username`, extra fields like `role: 'admin'`, numeric username, short password), Nest immediately returns **HTTP 400** with a list of messages — **no TCP message is sent**.

```ts
@Post('users')
@UseGuards(AuthGuard)
createUser(@Body() dto: CreateUserDto) {
  return this.apiGatewayService.createUser(dto);
}
```

### Step 2 — Gateway service delegates to `ClientProxy`
`ApiGatewayService.createUser` calls `forward(this.usersClient, 'users.create', dto)`:
- `client.send('users.create', dto ?? {})` serializes `{ pattern: 'users.create', data: dto }` over TCP.
- `firstValueFrom(...pipe(timeout(5000)))` subscribes to the Observable and waits up to 5 seconds for one reply.
- `forward()` replaces an omitted payload with `{}` because `ClientProxy.send` rejects `undefined` payloads (`InvalidMessageException`).

### Step 3 — Microservice receives and validates again
In `users-service`:
1. TCP transport deserializes JSON (classes and decorators do **not** travel over TCP — plain JSON arrives).
2. Global **RPC `ValidationPipe`** uses `@Payload() dto: CreateUserDto` metadata to transform plain JSON back into a `CreateUserDto` class and validate it again. This protects the microservice even if another client connects directly to TCP `3002` without going through the gateway.

```ts
@MessagePattern(USERS_PATTERNS.CREATE)
create(@Payload() dto: CreateUserDto) {
  return this.usersServiceService.create(dto);
}
```

### Step 4 — Repository + parameterized SQL run
`UsersServiceService` never writes raw SQL strings with interpolated input. All SQL values are bound as parameters:

- **Find all (Repository method):**
  `this.usersRepository.find({ order: { createdAt: 'ASC' } })`
- **Duplicate check (parameterized QueryBuilder):**
  ```ts
  this.usersRepository
    .createQueryBuilder('user')
    .where('user.username = :username OR user.email = :email', { username, email })
    .getOne();
  ```
  SQL sent to Postgres uses `$1`/`$2` placeholders and binds values separately. If `username` is `' OR '1'='1`, Postgres compares it **as a literal string** — it can never change the SQL syntax.
- **Insert (Repository method):**
  `this.usersRepository.create({ username, email })` then `await this.usersRepository.save(entity)`.
- **Unique constraint race safety:** if two concurrent requests pass the pre-check, Postgres raises error `23505`, which is caught and mapped to `RpcException({ statusCode: 409 })`.

### Step 5 — Response travels back
1. Entity is mapped to a safe `User` response `{ id, username, email, createdAt: ISO-string }` (never leaks `passwordHash` or extra DB fields).
2. Gateway returns HTTP `201 Created` JSON to the client.

---

## 4. Complete Endpoint Mapping & Payload Contracts

### System
| HTTP Request | Pattern | Payload Sent (`data`) | Handler Signature |
| --- | --- | --- | --- |
| `GET /` | *(local)* | — | returns `'Hello World!'` |
| `GET /health` | `auth.hello` + `users.hello` | `{}` | `getHello()` |

### Auth (`auth-service` on TCP 3001)
| HTTP Request | Auth Guard | Cookie Effect | Message Pattern | Payload Sent (`data`) | DTO |
| --- | --- | --- | --- | --- | --- |
| `POST /auth/register` | Public | **Sets** `access_token` cookie | `auth.register` | `{ username, email, password }` | `@MinLength(8)` password, `@IsEmail()`, username pattern |
| `POST /auth/login` (`200`) | Public | **Sets** `access_token` cookie | `auth.login` | `{ username, password }` | non-empty strings (`username` intentionally allows special chars so injection probes hit parameterized SQL and get 401) |
| `POST /auth/logout` (`200`) | Public (CSRF-guarded) | **Clears** `access_token` cookie | `auth.logout` | `{ token }` (if cookie/header token present) | `ValidateTokenDto` (`@IsUUID('4')`) — errors ignored by gateway so cookie still clears |
| `GET /auth/validate` (`?token=` or cookie) | `AuthGuard` | Uses cookie if sent | `auth.validate` | `{ token }` | `ValidateTokenDto` (`@IsUUID('4')`) |

### Users (`users-service` on TCP 3002) — all require `AuthGuard` + `CsrfGuard`
| HTTP Request | Message Pattern | Payload Sent (`data`) | Handler Receives (`@Payload()`) | DTO |
| --- | --- | --- | --- | --- |
| `GET /users` | `users.find_all` | `{}` | `findAll()` | — |
| `GET /users/:id` | `users.find_one` | `{ id }` | `payload: UserIdDto` | `@IsUUID('4') id` |
| `POST /users` | `users.create` | `{ username, email }` | `dto: CreateUserDto` | `@IsEmail()`, `@Matches` username |
| `PATCH /users/:id` | `users.update` | `{ id, dto }` | `payload: UpdateUserMessageDto` | `@IsUUID id` + `@ValidateNested() @Type(() => UpdateUserDto) dto` |
| `DELETE /users/:id` | `users.remove` | `{ id }` | `payload: UserIdDto` | `@IsUUID('4') id` |

`UpdateUserMessageDto` is important: `@ValidateNested()` + `@Type(() => UpdateUserDto)` (from `class-transformer`) lets `class-validator` validate the **nested** `dto` object (plain JSON without `@Type` wouldn't be checked).

---

## 5. How Errors Travel Back (And the Microservice Validation Trap)

### Default Nest behavior trap
By default, Nest's `ValidationPipe` throws **`BadRequestException`** (an `HttpException`). In a TCP microservice, `BaseRpcExceptionFilter` only forwards `RpcException` objects. Any non-`RpcException` (including `BadRequestException`) gets logged as an unknown internal error and serialized to the client as:

```json
{ "status": "error", "message": "Internal server error" }
```

The gateway would then see no `statusCode` and return **HTTP 503** instead of 400.

### How this project solves it
- **Gateway** uses `createHttpValidationPipe()` → `exceptionFactory` throws `BadRequestException` (`statusCode: 400`, `message: string[]`).
- **Microservices** use `createRpcValidationPipe()` → `exceptionFactory` throws **`RpcException({ statusCode: 400, message: string[], error: 'Bad Request' })`**.
- Services also throw `RpcException({ statusCode, message, error })` directly for business errors (`401` bad credentials/token, `404` not found, `409` duplicate).
- `ApiGatewayService.forward()` checks `rpcError.statusCode`: if present, rethrows `HttpException({ statusCode, message, error }, statusCode)` so the HTTP client gets the real status (`400`, `401`, `404`, `409`).
- **Everything else** (microservice down, connection refused, timeout, unhandled bug without `statusCode`) becomes **HTTP 503 Service Unavailable**.

---

## 6. SQL Injection & Password Security Notes

1. **Parameterized queries everywhere:**
   - QueryBuilder conditions always use `:name` placeholders with a separate `{ name: value }` parameters object (compiled to Postgres `$1, $2, ...`).
   - Repository methods (`find`, `save`, `delete`, `findOne({ where })`) parameterize criteria automatically.
   - **Never** write `` `WHERE username = '${username}'` `` — that is string concatenation and is vulnerable.
2. **UUID type casting safety:** `id` and `token` are validated with `@IsUUID('4')` before reaching Postgres `uuid` columns, so malformed strings return `400` instead of a Postgres `invalid input syntax for type uuid` error.
3. **Input validation is a second layer, not a substitute for parameters:**
   - Strict DTO rules block `' OR '1'='1` in `username` on create/register (400).
   - `login` accepts arbitrary non-empty usernames so `' OR '1'='1` reaches the SQL query — and returns **401 Invalid credentials** because the parameter is bound safely.
4. **Password hashing:** `auth-service` hashes passwords with Node's built-in **`crypto.scrypt`** and a random 16-byte salt (`salt:hashHex`), verified with `timingSafeEqual`. The `passwordHash` column has `select: false` so normal `findOne` calls never select it (login explicitly adds `.addSelect('account.passwordHash')`). Passwords are never stored or returned in plaintext.

---

## 7. Shared Code (`@app/common`)

Imports from `@app/common` resolve to `libs/common/index.ts`:

| Export | File | Purpose |
| --- | --- | --- |
| `appConfigModule` | `libs/common/config/config.module.ts` | Global `ConfigModule.forRoot` with Joi validation; loads `.env.<NODE_ENV>` then `.env` (first file wins on duplicate keys; `process.env` overrides files). |
| `envValidationSchema` | `libs/common/config/env.validation.ts` | Validates ports, CORS, `AUTH_DB_*`, `USERS_DB_*` (with safe local defaults). |
| `AUTH_SERVICE`, `USERS_SERVICE`, patterns | `libs/common/constants/message-patterns.ts` | Injection tokens and TCP pattern strings. |
| `CreateUserDto`, `UpdateUserDto`, `RegisterDto`, `LoginDto`, `UserIdDto`, `ValidateTokenDto`, `UpdateUserMessageDto` | `libs/common/dto/` | `class-validator` **classes** (shared by gateway and microservices so both validate identically). |
| `User`, `AuthResponse` | `libs/common/interfaces/index.ts` | Response TypeScript interfaces (`createdAt` is an ISO string). |
| `createHttpValidationPipe`, `createRpcValidationPipe` | `libs/common/validation/validation-pipe.ts` | Shared `ValidationPipe` factories (`whitelist`, `forbidNonWhitelisted`, `transform`, custom `exceptionFactory`). |

---

## 8. Things That Surprise People

1. **Two separate databases, not shared tables.**
   - `auth-service` writes `accounts` in `auth_db`; `users-service` writes `users` in `users_db`.
   - Calling `POST /auth/register` creates an account in `auth-service` **only**. It will not appear in `GET /users`. Users persist across restarts in Postgres.
   - Tokens are still simple in-memory UUIDs (`token -> userId` Map inside `auth-service`), so restarting `auth-service` invalidates previously issued tokens.

2. **All 3 processes + Postgres must be running.**
   - If Postgres is down, `auth-service` and `users-service` fail at startup (TypeORM can't connect).
   - If a microservice process is down while gateway is up, routes calling it return **503**.

3. **Users endpoints are protected by auth.**
   - `GET /users`, `POST /users`, etc. require a valid session cookie (`access_token`) or `Authorization: Bearer <token>` header and return `401` otherwise.
   - `GET /auth/validate` also goes through `AuthGuard`, so it accepts `?token=`, `Cookie: access_token=...`, or `Authorization: Bearer ...` — the token is sent to `auth.validate` once and `AuthGuard` returns the resolved user.

---

## 9. CSRF Protection with SameSite Cookies

### Why SameSite matters here
CSRF only works when the browser **automatically attaches credentials** (cookies) to a cross-site request. Once we store the session token in a cookie, the browser handles attaching it — so SameSite + Origin checks are required to stop another website from using your logged-in session.

### Layer 1 — SameSite cookie (`httpOnly` + `sameSite`)
On `POST /auth/register` and `POST /auth/login` (and never on failed login), the gateway calls Express `res.cookie('access_token', token, ...)`:

```
Set-Cookie: access_token=<uuid>; Max-Age=3600; Path=/; HttpOnly; Priority=High; SameSite=Strict
```
- **`SameSite=Strict`** (default from `COOKIE_SAMESITE=strict`): browsers refuse to attach this cookie to **any** cross-site request (even top-level navigations or `<img>`/`<form>` submissions). Allowed values: `strict` | `lax` | `none`.
- **`HttpOnly`**: frontend JavaScript cannot read the token via `document.cookie` (limits XSS token theft).
- **`Secure`**: defaults to `true` when `NODE_ENV=production` and `false` locally so `http://localhost` works. Override with `COOKIE_SECURE=true/false`. **`SameSite=None` without `Secure=true` throws when issuing the cookie** (browsers reject `SameSite=None` cookies without `Secure`).
- **Host-only cookie**: `Domain` is intentionally omitted, so sibling subdomains cannot read or overwrite (`cookie tossing`) the session cookie.

### Layer 2 — Global `CsrfGuard` (defense in depth for all state-changing routes)
`apps/api-gateway/src/auth/csrf.guard.ts` is registered as `APP_GUARD` so **every current and future route** is protected, including when `COOKIE_SAMESITE=lax` or `none` or for public endpoints without cookies:

For methods other than `GET`, `HEAD`, `OPTIONS`:
- Rejects `Sec-Fetch-Site: cross-site` -> **403**.
- Rejects an `Origin` header that is neither **same-origin** (`protocol://host` of the request) nor listed in `CORS_ORIGINS` -> **403**.
- Non-browser clients (`curl`, Postman, REST Client) normally send neither `Origin` nor `Sec-Fetch-Site` and are allowed — CSRF is a browser-only attack where browsers always send `Origin` and `Sec-Fetch-Site` on cross-site POSTs.

This protects:
- Authenticated mutations (`POST/PATCH/DELETE /users*`) even with a valid victim cookie.
- **Login CSRF** (`POST /auth/login` cross-site -> attacker tricks victim into logging into attacker's account) -> **403**.
- **Forced logout CSRF** (`POST /auth/logout` cross-site) -> **403**.

### Layer 3 — Strict CORS + JSON-only bodies + Server-side revocation
- `buildCorsOptions` never allows `*`, sets `credentials: true` and `allowedHeaders` (`Content-Type`, `Authorization`, `Accept`, `Origin`, `X-Requested-With`), so disallowed origins cannot even read CORS responses in a browser.
- DTO routes expect JSON bodies; classic HTML `<form>` CSRF can only send `application/x-www-form-urlencoded` / `text/plain` / `multipart/form-data` (which Express's JSON body parser leaves `{}` -> `400` from DTOs).
- `POST /auth/logout` deletes the token from `auth-service`'s in-memory token map via the `auth.logout` TCP pattern and clears the cookie (`Expires=Thu, 01 Jan 1970`, matching `Path`, `HttpOnly`, `SameSite`, `Secure` attributes). Old cookies return **401** after logout.

### SameSite & Site Hostname Gotcha
Browsers define "same site" by **scheme + registrable domain**, not port:
- `http://localhost:5173` -> `http://localhost:3000` is **same-site** (`Sec-Fetch-Site: same-site`), so the cookie is sent even with `SameSite=Strict`. `Origin: http://localhost:5173` must be listed in `CORS_ORIGINS` (default dev allowlist already includes it) for `CsrfGuard` to allow it.
- `http://localhost:5173` -> `http://127.0.0.1:3000` is **cross-site** (different hostnames!), so `SameSite=Strict` cookies are NOT sent and `CsrfGuard` blocks `Sec-Fetch-Site: cross-site` POSTs. Keep frontend and gateway on the same hostname (`localhost` with `localhost`, or `app.example.com` with `api.example.com`).

### Cookie env vars (`libs/common/config/env.validation.ts`)
| Variable | Default | Purpose |
| --- | --- | --- |
| `COOKIE_SAMESITE` | `strict` | `strict` \| `lax` \| `none` (validated case-insensitively, stored lowercase) |
| `COOKIE_SECURE` | `true` in prod, `false` otherwise | Explicit boolean override; must be `true` if `COOKIE_SAMESITE=none` |
| `COOKIE_MAX_AGE_MS` | `3600000` (1 hour) | Cookie lifetime in ms (converted by Express to `Max-Age` seconds + `Expires`) |

---

## 10. Running and Testing Locally

```bash
# 1. Start Postgres on localhost:5437 (auth_db + users_db)
docker compose up -d

# 2. Open 3 terminals in project root:
# Terminal 1 - HTTP gateway on :3000
npm run start:gateway

# Terminal 2 - Auth TCP microservice on :3001
npm run start:auth

# Terminal 3 - Users TCP microservice on :3002
npm run start:users
```

Then open **`app.http`** with VS Code REST Client (includes happy paths, 400/401/404/409 cases, SQL injection probes, SameSite cookie flows, and CSRF cross-site attack simulations expecting 403). Run `login` first so `{{login.response.body.accessToken}}` is populated for subsequent cookie-authenticated requests.

Tests (do not require Postgres — repositories are mocked):
```bash
npm test           # unit tests (validation pipes, parameterized query assertions, SQLi tests, HTTP mapping)
npm run test:e2e   # gateway HTTP e2e tests (mocked TCP clients)
```
