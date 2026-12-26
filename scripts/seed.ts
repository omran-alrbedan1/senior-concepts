import { randomUUID } from 'crypto';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { Client } from 'pg';
import { from as copyFrom } from 'pg-copy-streams';
import { config as loadEnv } from 'dotenv';
import configuration from '../src/config/configuration';
import { OrderStatus } from '../src/orders/entities/order-status.enum';

loadEnv({ path: `.env.${process.env.NODE_ENV ?? 'development'}` });
loadEnv({ path: '.env' });

const { database } = configuration();

interface SeedOptions {
  orders: number;
  users: number;
  batchSize: number;
  days: number;
  reset: boolean;
  experimental: boolean;
  events: number;
  notes: number;
}

function parseArgs(): SeedOptions {
  const arg = (name: string, fallback: number): number => {
    const match = process.argv.find((item) => item.startsWith(`--${name}=`));
    return match ? Number(match.split('=')[1]) : fallback;
  };

  return {
    orders: arg('orders', 1_000_000),
    users: arg('users', 5_000),
    batchSize: arg('batch', 10_000),
    days: arg('days', 365),
    reset: process.argv.includes('--reset'),
    experimental: process.argv.includes('--experimental'),
    events: arg('events', 200_000),
    notes: arg('notes', 50_000),
  };
}

function weightedStatus(value: number): OrderStatus {
  if (value < 0.55) return OrderStatus.COMPLETED;
  if (value < 0.7) return OrderStatus.PROCESSING;
  if (value < 0.82) return OrderStatus.PENDING;
  if (value < 0.92) return OrderStatus.CANCELLED;
  return OrderStatus.REFUNDED;
}

async function copyCsv(
  client: Client,
  sql: string,
  generate: (write: (line: string) => void) => void,
): Promise<void> {
  const copyStream = client.query(copyFrom(sql));
  const readable = new Readable({
    read() {
      try {
        let lines = 0;
        generate((line) => {
          this.push(line);
          lines += 1;
        });
        if (lines === 0) this.push(null);
      } catch (error) {
        this.destroy(error as Error);
      }
    },
  });

  await pipeline(readable, copyStream);
}

function csvBatchGenerator(
  total: number,
  batchSize: number,
  buildRow: (index: number) => string,
): (write: (line: string) => void) => void {
  let cursor = 0;

  return (write: (line: string) => void) => {
    const end = Math.min(cursor + batchSize, total);
    for (let i = cursor; i < end; i += 1) {
      write(buildRow(i));
    }
    cursor = end;
  };
}

async function seed(): Promise<void> {
  const options = parseArgs();
  const client = new Client({
    host: database.host,
    port: database.port,
    user: database.username,
    password: database.password,
    database: database.database,
  });

  await client.connect();
  const started = Date.now();

  try {
    if (options.reset) {
      console.log('Truncating existing data...');
      await client.query('TRUNCATE TABLE orders, users, exp_order_events, exp_order_notes');
    }

    console.log(`Seeding ${options.users} users...`);
    const userIds: string[] = [];
    const userStart = Date.now();
    await copyCsv(
      client,
      'COPY users (id, email, name, created_at, updated_at) FROM STDIN WITH (FORMAT csv)',
      csvBatchGenerator(options.users, options.batchSize, (i) => {
        const id = randomUUID();
        userIds.push(id);
        const now = new Date().toISOString();
        return `${id},user${i + 1}@example.com,User ${i + 1},${now},${now}\n`;
      }),
    );
    console.log(`  users done in ${((Date.now() - userStart) / 1000).toFixed(2)}s`);

    const windowMs = options.days * 24 * 60 * 60 * 1000;
    const endMs = Date.now();

    console.log(`Seeding ${options.orders.toLocaleString()} orders...`);
    const orderStart = Date.now();
    let lastProgress = orderStart;

    await copyCsv(
      client,
      'COPY orders (id, user_id, reference_code, status, total, created_at, updated_at) FROM STDIN WITH (FORMAT csv)',
      csvBatchGenerator(options.orders, options.batchSize, (i) => {
        const timestamp = new Date(
          endMs - Math.floor(Math.random() * windowMs),
        ).toISOString();
        const skew = Math.pow(Math.random(), 1.6);
        const userId = userIds[Math.min(userIds.length - 1, Math.floor(skew * userIds.length))];
        const total = (15 + Math.pow(Math.random(), 2) * 985).toFixed(2);
        const status = weightedStatus(Math.random());
        const referenceCode = `ORD-${String(i + 1).padStart(12, '0')}`;
        const now = Date.now();
        if (now - lastProgress > 5000) {
          lastProgress = now;
          console.log(
            `  ${i.toLocaleString()} / ${options.orders.toLocaleString()} orders (${((now - orderStart) / 1000).toFixed(1)}s)`,
          );
        }
        return `${randomUUID()},${userId},${referenceCode},${status},${total},${timestamp},${timestamp}\n`;
      }),
    );
    console.log(`  orders done in ${((Date.now() - orderStart) / 1000).toFixed(2)}s`);

    if (options.experimental) {
      const eventTypes = ['CREATED', 'PAID', 'SHIPPED', 'CANCELLED', 'REFUNDED'];
      const channels = ['web', 'mobile', 'marketplace', 'pos'];
      const regions = ['eu', 'us', 'apac', 'latam'];
      const startMs = endMs - windowMs;

      console.log(`Seeding ${options.events.toLocaleString()} experimental events...`);
      const eventsStart = Date.now();
      await copyCsv(
        client,
        'COPY exp_order_events (occurred_at, user_id, event_type, payload) FROM STDIN WITH (FORMAT csv)',
        csvBatchGenerator(options.events, options.batchSize, (i) => {
          const occurredAt = new Date(
            startMs + ((endMs - startMs) * i) / options.events,
          ).toISOString();
          const userId = userIds[i % userIds.length];
          const eventType = eventTypes[i % eventTypes.length];
          const channel = channels[i % channels.length];
          const region = regions[(i * 7) % regions.length];
          const payload = JSON.stringify({
            channel,
            region,
            amount: Number((20 + Math.random() * 400).toFixed(2)),
          }).replace(/"/g, '""');
          return `${occurredAt},${userId},${eventType},"${payload}"\n`;
        }),
      );
      console.log(`  events done in ${((Date.now() - eventsStart) / 1000).toFixed(2)}s`);

      const words = [
        'delivery delayed package damaged',
        'refund requested customer support',
        'express shipping fragile item',
        'order confirmed payment received',
        'wrong address contact courier',
      ];

      console.log(`Seeding ${options.notes.toLocaleString()} experimental notes...`);
      await copyCsv(
        client,
        'COPY exp_order_notes (order_id, body) FROM STDIN WITH (FORMAT csv)',
        csvBatchGenerator(options.notes, options.batchSize, (i) => {
          const word = words[i % words.length];
          return `${randomUUID()},"${word} reference ${i}"\n`;
        }),
      );
    }

    console.log('Running ANALYZE to refresh planner statistics...');
    await client.query('ANALYZE users, orders');
    if (options.experimental) {
      await client.query('ANALYZE exp_order_events, exp_order_notes');
    }

    console.log(`Seed complete in ${((Date.now() - started) / 1000).toFixed(2)}s`);
  } finally {
    await client.end();
  }
}

seed().catch((error: unknown) => {
  console.error('Seeding failed:', error);
  process.exitCode = 1;
});
