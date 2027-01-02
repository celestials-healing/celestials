import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MongoClient } from 'mongodb';

function loadEnvLocalIfPresent() {
  const envPath = resolve(process.cwd(), '.env.local');
  if (!existsSync(envPath)) {
    return;
  }

  if (typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(envPath);
    return;
  }

  const raw = readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) {
      continue;
    }
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

function assertLocalCelestialsDatabase(rawUri) {
  if (!rawUri || typeof rawUri !== 'string') {
    throw new Error('MONGODB_URI is required.');
  }

  const parsed = new URL(rawUri);
  if (parsed.protocol !== 'mongodb:') {
    throw new Error('Refusing non-standard or SRV MongoDB URI for local cleanup.');
  }

  const host = parsed.hostname.toLowerCase();
  if (host !== '127.0.0.1' && host !== 'localhost') {
    throw new Error(`Refusing non-local MongoDB host "${host}".`);
  }

  const dbName = parsed.pathname.replace(/^\//, '').split('/')[0];
  if (dbName !== 'celestials') {
    throw new Error(`Refusing unexpected database "${dbName}". Expected "celestials".`);
  }

  return dbName;
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const apply = args.has('--apply');
  const includePaymentReferenced = args.has('--include-payment-referenced');

  loadEnvLocalIfPresent();

  const uri = process.env.MONGODB_URI;
  const dbName = assertLocalCelestialsDatabase(uri);
  const adminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();

  const client = new MongoClient(uri);
  await client.connect();

  try {
    const db = client.db(dbName);
    const users = await db
      .collection('users')
      .find({}, { projection: { _id: 1, email: 1, isVerified: 1 } })
      .toArray();

    const paymentUserIds = new Set(
      (await db.collection('payments').distinct('userId')).map(String)
    );
    const paymentOrderUserIds = new Set(
      (await db.collection('paymentorders').distinct('userId')).map(String)
    );

    const retainedVerifiedIds = [];
    const retainedAdminIds = [];
    const unverifiedWithPaymentsIds = [];
    const unverifiedNoPaymentsIds = [];

    for (const user of users) {
      const id = String(user._id);
      const email = String(user.email || '').trim().toLowerCase();
      const isAdmin = Boolean(adminEmail) && email === adminEmail;

      if (isAdmin) {
        retainedAdminIds.push(user._id);
        continue;
      }

      if (user.isVerified === true) {
        retainedVerifiedIds.push(user._id);
        continue;
      }

      if (paymentUserIds.has(id) || paymentOrderUserIds.has(id)) {
        unverifiedWithPaymentsIds.push(user._id);
      } else {
        unverifiedNoPaymentsIds.push(user._id);
      }
    }

    const summary = {
      mode: apply ? 'APPLY' : 'DRY_RUN',
      totalUsers: users.length,
      retainedVerifiedCount: retainedVerifiedIds.length,
      retainedAdminCount: retainedAdminIds.length,
      unverifiedWithPaymentsCount: unverifiedWithPaymentsIds.length,
      unverifiedWithoutPaymentsCount: unverifiedNoPaymentsIds.length,
      deletedCount: 0,
      adminMarkedVerified: false,
    };

    if (apply) {
      const idsToDelete = includePaymentReferenced
        ? [...unverifiedNoPaymentsIds, ...unverifiedWithPaymentsIds]
        : [...unverifiedNoPaymentsIds];

      if (idsToDelete.length > 0) {
        const res = await db
          .collection('users')
          .deleteMany({ _id: { $in: idsToDelete } });
        summary.deletedCount = res.deletedCount;
      }
    }

    console.log(JSON.stringify(summary, null, 2));
  } finally {
    await client.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : 'Cleanup script failed.');
  process.exit(1);
});
