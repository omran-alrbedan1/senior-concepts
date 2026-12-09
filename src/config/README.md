# Configuration Management

This directory contains the professional configuration management system for the NestJS application using `@nestjs/config` and Joi validation.

## Table of Contents

1. [Introduction](#introduction)
2. [NestJS ConfigModule](#nestjs-configmodule)
3. [Joi Validation](#joi-validation)
4. [Configuration Architecture](#configuration-architecture)
5. [Dependency Injection](#dependency-injection)
6. [Environment Management](#environment-management)
7. [Security Best Practices](#security-best-practices)
8. [Practical Examples](#practical-examples)
9. [Common Mistakes](#common-mistakes)

---

## Introduction

### What are Environment Variables?

Environment variables are dynamic values that affect the behavior of processes running on a computer or application. They are part of the environment in which a process runs. Examples include:

- Database connection strings
- API keys
- Port numbers
- Feature flags
- Service URLs

### Why Applications Need Environment Variables

1. **Separation of Concerns**: Configuration is separated from code
2. **Security**: Sensitive data is not hardcoded in source code
3. **Flexibility**: Same code can run in different environments (dev, staging, prod)
4. **Scalability**: Easy to deploy across different infrastructure
5. **Maintainability**: Changes to configuration don't require code changes

### Why Hardcoding Credentials is Dangerous

Hardcoding credentials in source code is a critical security vulnerability because:

- **Exposure in Version Control**: Credentials are committed to Git repositories
- **Shared Access**: All developers have access to production secrets
- **Difficult Rotation**: Changing credentials requires code changes and redeployment
- **Compliance Violations**: Violates security standards (PCI-DSS, GDPR, SOC2)
- **Audit Trail**: No way to track who accessed what credentials when

---

## NestJS ConfigModule

### What `@nestjs/config` Provides

The `@nestjs/config` package is the official NestJS solution for configuration management. It provides:

- **Centralized Configuration**: All configuration in one place
- **Environment Variable Loading**: Automatic loading from `.env` files
- **Type Safety**: Strong TypeScript support
- **Validation**: Integration with Joi for runtime validation
- **Namespaced Configuration**: Organize configuration by feature
- **Global Access**: Make configuration available across all modules

### How ConfigModule Works

ConfigModule loads configuration from environment variables and makes it available through the ConfigService. Here's how it's configured in our application:

```typescript
import { ConfigModule } from '@nestjs/config';
import { validationSchema } from './config/validation.schema.js';
import configuration from './config/configuration.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,              // Available in all modules
      envFilePath: ['.env'],        // Load from .env file
      load: [configuration],       // Load namespaced configs
      validationSchema,            // Joi validation schema
      validationOptions: {
        allowUnknown: true,         // Allow unknown env vars
        abortEarly: false,          // Show all validation errors
      },
    }),
  ],
})
export class AppModule {}
```

### What ConfigService Does

ConfigService is the primary way to access configuration values in your application:

```typescript
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class ExampleService {
  constructor(private readonly configService: ConfigService) {}

  getPort(): number {
    return this.configService.get<number>('app.port', 3000);
  }
}
```

### What `isGlobal` Means

When `isGlobal: true` is set in ConfigModule.forRoot():

- ConfigService is available in all modules without importing ConfigModule
- No need to import ConfigModule in every feature module
- Reduces boilerplate code
- Makes configuration easily accessible throughout the application

### How `envFilePath` Works

The `envFilePath` option specifies which environment files to load:

```typescript
envFilePath: ['.env']  // Loads .env from project root
```

You can also load multiple files (they are merged, later files override earlier ones):

```typescript
envFilePath: ['.env', '.env.local']
```

---

## Joi Validation

### What is Joi?

Joi is a schema description language and data validator for JavaScript. It allows you to create schemas that validate data against rules like:

- Required vs optional fields
- Data types (string, number, boolean, etc.)
- Value ranges (min, max)
- Allowed values (enum-like)
- Custom validation logic

### Why Runtime Validation is Important

TypeScript provides compile-time type checking, but:

- **Environment Variables are Runtime**: They exist when the application runs, not when it compiles
- **No TypeScript Validation**: TypeScript can't validate `.env` files
- **Early Failure**: Validation catches errors before the application starts
- **Documentation**: Schema serves as documentation of required variables
- **Type Safety**: Ensures values match expected types

### Difference Between TypeScript Types and Runtime Validation

| TypeScript Types | Runtime Validation (Joi) |
|-----------------|--------------------------|
| Checked at compile time | Checked at runtime |
| Doesn't validate `.env` files | Validates actual environment values |
| Can be bypassed | Cannot be bypassed |
| No defaults enforced | Can enforce defaults |
| No custom validation rules | Supports complex validation logic |

### How `Joi.object()` Works

`Joi.object()` creates a schema that validates an object:

```typescript
const schema = Joi.object({
  PORT: Joi.number().port().default(3000),
  NODE_ENV: Joi.string().valid('development', 'production'),
});
```

### Joi Validation Methods

#### `.required()`

Marks a field as mandatory. The application will fail to start if the variable is missing:

```typescript
DATABASE_HOST: Joi.string().required()
```

#### `.optional()`

Marks a field as optional. The application will start even if the variable is missing:

```typescript
REDIS_PASSWORD: Joi.string().optional()
```

#### `.default()`

Provides a default value if the variable is not set:

```typescript
PORT: Joi.number().port().default(3000)
```

#### `.valid()`

Restricts values to a specific set:

```typescript
NODE_ENV: Joi.string().valid('development', 'production', 'test')
```

#### `.min()` and `.max()`

Restricts string length or numeric ranges:

```typescript
JWT_SECRET: Joi.string().min(32).required()
PORT: Joi.number().port().min(1024).max(65535)
```

#### `.port()`

Validates that a number is a valid port (1-65535):

```typescript
PORT: Joi.number().port().default(3000)
REDIS_PORT: Joi.number().port().default(6379)
```

#### `.uri()`

Validates that a string is a valid URI:

```typescript
DATABASE_URL: Joi.string().uri().required()
```

#### `.email()`

Validates that a string is a valid email address:

```typescript
SMTP_USER: Joi.string().email().required()
```

#### `.when()`

Conditional validation based on other fields:

```typescript
DB_PASSWORD: Joi.string()
  .when('DB_HOST', {
    is: 'localhost',
    then: Joi.optional(),
    otherwise: Joi.required(),
  })
```

### How Validation Integrates with ConfigModule

The validation schema is passed to ConfigModule.forRoot():

```typescript
ConfigModule.forRoot({
  validationSchema,
  validationOptions: {
    allowUnknown: true,   // Don't fail on unknown env vars
    abortEarly: false,    // Show all validation errors
  },
})
```

### What Happens When Validation Fails

When validation fails:

1. The application **does not start**
2. A detailed error message is shown indicating which variables failed validation
3. The error includes the expected format and the actual value received
4. This prevents the application from running with invalid configuration

Example error:
```
Error: "PORT" must be a valid port
  at Object.validate (node_modules/joi/lib/index.js:45:23)
```

---

## Configuration Architecture

### Why Configuration Should Be Separated into Files

Separating configuration into files provides:

- **Organization**: Related configuration grouped together
- **Maintainability**: Easy to find and modify specific configurations
- **Reusability**: Configuration can be imported and used in tests
- **Clarity**: Clear separation of concerns
- **Testing**: Easy to mock configuration for tests

### What `registerAs()` Does

`registerAs()` creates a namespaced configuration factory. It:

- Groups related configuration under a namespace
- Provides a clean API for accessing configuration
- Supports type inference
- Can be used with dependency injection

Example:

```typescript
import { registerAs } from '@nestjs/config';

export default registerAs('database', () => ({
  host: process.env.DATABASE_HOST,
  port: Number(process.env.DATABASE_PORT),
  username: process.env.DATABASE_USERNAME,
  password: process.env.DATABASE_PASSWORD,
  database: process.env.DATABASE_NAME,
}));
```

### How Namespaced Configuration Works

Namespaced configuration allows you to access related settings as a group:

```typescript
// Instead of:
const host = configService.get('DATABASE_HOST');
const port = configService.get('DATABASE_PORT');
const user = configService.get('DATABASE_USERNAME');

// You can use:
const dbConfig = configService.get('database');
const host = dbConfig.host;
const port = dbConfig.port;
const user = dbConfig.username;
```

### Configuration Files in This Project

#### `app.config.ts`

Application-level configuration:

```typescript
export default registerAs('app', () => ({
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT) || 3000,
}));
```

Usage:
```typescript
const port = this.configService.get<number>('app.port');
```

#### `redis.config.ts`

Redis connection configuration:

```typescript
export default registerAs('redis', () => ({
  host: process.env.REDIS_HOST || 'localhost',
  port: Number(process.env.REDIS_PORT) || 6379,
  password: process.env.REDIS_PASSWORD || '',
  db: Number(process.env.REDIS_DB) || 0,
}));
```

Usage:
```typescript
const redisConfig = this.configService.get('redis');
```

#### `rate-limit.config.ts`

Rate limiting configuration:

```typescript
export default registerAs('rateLimit', () => ({
  enabled: process.env.RATE_LIMIT_ENABLED === 'true',
  short: {
    ttl: Number(process.env.RATE_LIMIT_TTL_SHORT) || 4,
    limit: Number(process.env.RATE_LIMIT_LIMIT_SHORT) || 3,
    blockDuration: Number(process.env.RATE_LIMIT_BLOCK_DURATION_SHORT) || 600,
  },
  // ... medium and long configs
}));
```

Usage:
```typescript
const rateLimitConfig = this.configService.get('rateLimit');
```

#### `configuration.ts`

Central registry of all configuration factories:

```typescript
import appConfig from './app.config.js';
import redisConfig from './redis.config.js';
import rateLimitConfig from './rate-limit.config.js';

export default [appConfig, redisConfig, rateLimitConfig];
```

---

## Dependency Injection

### How to Inject ConfigService

ConfigService is injected through NestJS's dependency injection system:

```typescript
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class MyService {
  constructor(private readonly configService: ConfigService) {}
}
```

### How to Retrieve Configuration Values

#### Simple Values

```typescript
const port = this.configService.get<number>('PORT', 3000);
```

The second parameter is the default value if the key is not found.

#### Namespaced Configuration

```typescript
const appConfig = this.configService.get('app');
const port = appConfig.port;
```

#### Strongly Typed Access

```typescript
interface AppConfig {
  nodeEnv: string;
  port: number;
}

const appConfig = this.configService.get<AppConfig>('app');
```

### How to Retrieve Namespaced Configuration

```typescript
// Get entire namespace
const redisConfig = this.configService.get('redis');

// Get specific property
const redisHost = this.configService.get<string>('redis.host');
const redisPort = this.configService.get<number>('redis.port');
```

### How to Use Typed Configuration

Define an interface for your configuration:

```typescript
interface RedisConfig {
  host: string;
  port: number;
  password: string;
  db: number;
}

const redisConfig = this.configService.get<RedisConfig>('redis');
```

This provides type safety and IDE autocomplete.

---

## Environment Management

### Development Environment

For local development, use `.env` file:

```bash
NODE_ENV=development
PORT=3000
REDIS_HOST=localhost
REDIS_PORT=6379
```

### Production Environment

For production, environment variables should be provided by:

- **Cloud Providers**: AWS Secrets Manager, Azure Key Vault, Google Secret Manager
- **Kubernetes**: ConfigMaps and Secrets
- **Docker**: Environment variables in docker-compose.yml
- **CI/CD**: Secure environment variable injection

### Testing Environment

For tests, use `.env.test` or set environment variables in test setup:

```typescript
process.env.NODE_ENV = 'test';
process.env.REDIS_HOST = 'localhost';
```

### `.env.example`

The `.env.example` file documents all required environment variables with safe placeholder values:

```bash
# Application Configuration
NODE_ENV=development
PORT=3000

# Redis Configuration
REDIS_HOST=localhost
REDIS_PORT=6379
REDIS_PASSWORD=
REDIS_DB=0
```

**Never put real credentials in `.env.example`**.

### `.gitignore`

Always add `.env` files to `.gitignore`:

```gitignore
# dotenv environment variable files
.env
.env.development.local
.env.test.local
.env.production.local
.env.local
```

### Docker Environment Variables

In Docker Compose, use environment variables:

```yaml
services:
  app:
    environment:
      - NODE_ENV=production
      - PORT=3000
      - REDIS_HOST=redis
      - REDIS_PORT=6379
```

Or use `.env` file:

```yaml
services:
  app:
    env_file:
      - .env
```

---

## Security Best Practices

### Secret Management

1. **Never Commit Secrets**: Never commit `.env` files with real credentials
2. **Use Secret Managers**: Use AWS Secrets Manager, Azure Key Vault, or HashiCorp Vault
3. **Rotate Secrets**: Regularly rotate API keys and passwords
4. **Principle of Least Privilege**: Grant minimum necessary permissions
5. **Audit Access**: Log and audit access to secrets

### JWT Security

```typescript
JWT_SECRET: Joi.string().min(32).required()
```

- **Minimum Length**: At least 32 characters for strong security
- **No Defaults**: Never provide a default JWT secret
- **Environment-Specific**: Use different secrets for each environment
- **Rotation**: Rotate JWT secrets regularly

### Database Credentials

```typescript
DATABASE_PASSWORD: Joi.string().required()
```

- **Strong Passwords**: Use strong, unique passwords
- **Separate Accounts**: Use different accounts for different environments
- **Encryption**: Encrypt passwords at rest in secret managers
- **Connection Security**: Use SSL/TLS for database connections

### Production Configuration

- **No Defaults**: Never use default values for production secrets
- **Explicit Configuration**: Require all production variables explicitly
- **Validation**: Validate all production configuration before startup
- **Monitoring**: Monitor configuration changes and access

### Common Security Mistakes

1. ❌ Hardcoding credentials in source code
2. ❌ Committing `.env` files to version control
3. ❌ Using the same secrets across environments
4. ❌ Providing default values for secrets
5. ❌ Logging sensitive information
6. ❌ Exposing configuration in API responses
7. ❌ Not rotating credentials regularly
8. ❌ Using weak passwords or keys

---

## Practical Examples

### Adding a New Environment Variable

#### Step 1: Add to `.env.example`

```bash
# New Feature Configuration
FEATURE_ENABLED=true
FEATURE_API_KEY=
```

#### Step 2: Add to Joi Validation Schema

```typescript
// validation.schema.ts
export const validationSchema = Joi.object({
  // ... existing config
  FEATURE_ENABLED: Joi.boolean().default(false),
  FEATURE_API_KEY: Joi.string().when('FEATURE_ENABLED', {
    is: true,
    then: Joi.required(),
    otherwise: Joi.optional(),
  }),
});
```

#### Step 3: Add to Configuration File

```typescript
// feature.config.ts
export default registerAs('feature', () => ({
  enabled: process.env.FEATURE_ENABLED === 'true',
  apiKey: process.env.FEATURE_API_KEY || '',
}));
```

#### Step 4: Register in configuration.ts

```typescript
// configuration.ts
import featureConfig from './feature.config.js';

export default [appConfig, redisConfig, rateLimitConfig, featureConfig];
```

#### Step 5: Use in Service

```typescript
@Injectable()
export class FeatureService {
  constructor(private readonly configService: ConfigService) {}

  isEnabled(): boolean {
    return this.configService.get<boolean>('feature.enabled');
  }

  getApiKey(): string {
    return this.configService.get<string>('feature.apiKey');
  }
}
```

### Validating It Using Joi

```typescript
// Require API key when feature is enabled
FEATURE_API_KEY: Joi.string().when('FEATURE_ENABLED', {
  is: true,
  then: Joi.required().min(16),
  otherwise: Joi.optional(),
})
```

### Registering It in a Configuration Namespace

```typescript
export default registerAs('feature', () => ({
  enabled: process.env.FEATURE_ENABLED === 'true',
  apiKey: process.env.FEATURE_API_KEY || '',
  timeout: Number(process.env.FEATURE_TIMEOUT) || 5000,
}));
```

### Injecting and Using It in a NestJS Service

```typescript
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class FeatureService {
  constructor(private readonly configService: ConfigService) {}

  async callExternalApi(): Promise<void> {
    const config = this.configService.get('feature');

    if (!config.enabled) {
      throw new Error('Feature is disabled');
    }

    const response = await fetch('https://api.example.com', {
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
      },
      signal: AbortSignal.timeout(config.timeout),
    });

    // Handle response
  }
}
```

---

## Common Mistakes

### Using `process.env` Everywhere

❌ **Wrong**:
```typescript
@Injectable()
export class DatabaseService {
  connect() {
    const host = process.env.DATABASE_HOST;
    const port = process.env.DATABASE_PORT;
    // ...
  }
}
```

✅ **Correct**:
```typescript
@Injectable()
export class DatabaseService {
  constructor(private readonly configService: ConfigService) {}

  connect() {
    const dbConfig = this.configService.get('database');
    // ...
  }
}
```

### Forgetting Runtime Validation

❌ **Wrong**:
```typescript
ConfigModule.forRoot({
  isGlobal: true,
  envFilePath: ['.env'],
  // No validation!
})
```

✅ **Correct**:
```typescript
ConfigModule.forRoot({
  isGlobal: true,
  envFilePath: ['.env'],
  validationSchema,
  validationOptions: {
    allowUnknown: true,
    abortEarly: false,
  },
})
```

### Using Insecure Default Secrets

❌ **Wrong**:
```typescript
JWT_SECRET: Joi.string().default('secret123')
```

✅ **Correct**:
```typescript
JWT_SECRET: Joi.string().min(32).required()
```

### Duplicating Configuration

❌ **Wrong**:
```typescript
// database.config.ts
export default registerAs('database', () => ({
  host: process.env.DATABASE_HOST,
  port: Number(process.env.DATABASE_PORT),
}));

// app.module.ts
ThrottlerModule.forRoot({
  storage: new ThrottlerStorageRedisService({
    host: process.env.REDIS_HOST,  // Duplicate!
    port: Number(process.env.REDIS_PORT),
  }),
})
```

✅ **Correct**:
```typescript
// database.config.ts
export default registerAs('database', () => ({
  host: process.env.DATABASE_HOST,
  port: Number(process.env.DATABASE_PORT),
}));

// redis.config.ts
export default registerAs('redis', () => ({
  host: process.env.REDIS_HOST,
  port: Number(process.env.REDIS_PORT),
}));

// app.module.ts
ThrottlerModule.forRootAsync({
  inject: [ConfigService],
  useFactory: (configService: ConfigService) => {
    const redisConfig = configService.get('redis');
    return {
      storage: new ThrottlerStorageRedisService({
        host: redisConfig.host,
        port: redisConfig.port,
      }),
    };
  },
})
```

### Confusing TypeScript Types with Runtime Validation

TypeScript types ensure compile-time correctness, but Joi ensures runtime correctness. Both are needed:

```typescript
// TypeScript type (compile-time)
interface AppConfig {
  port: number;
}

// Joi validation (runtime)
const schema = Joi.object({
  PORT: Joi.number().port().default(3000),
});
```

---

## Summary

This configuration system provides:

- ✅ Centralized configuration management
- ✅ Runtime validation with Joi
- ✅ Namespaced configuration with `registerAs()`
- ✅ Type-safe access through ConfigService
- ✅ Environment-specific configuration
- ✅ Security best practices
- ✅ Comprehensive testing
- ✅ Educational documentation

For questions or issues, refer to:
- [NestJS Config Documentation](https://docs.nestjs.com/techniques/configuration)
- [Joi Documentation](https://joi.dev/)
