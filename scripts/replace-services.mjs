import fs from 'node:fs';
import Module, { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

function loadTranspiledReplacementModules() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'celestials-replace-cli-'));
  const libTempDir = path.join(tempDir, 'lib');
  const modelsTempDir = path.join(tempDir, 'models');
  const localRequire = createRequire(path.join(projectRoot, 'package.json'));
  const originalResolveFilename = Module._resolveFilename;

  const cleanup = () => {
    Module._resolveFilename = originalResolveFilename;
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // Ignore temporary dir cleanup failures
    }
  };

  try {
    fs.mkdirSync(libTempDir, { recursive: true });
    fs.mkdirSync(modelsTempDir, { recursive: true });
    fs.writeFileSync(path.join(tempDir, 'package.json'), '{"type":"commonjs"}\n', 'utf8');

    const files = [
      { src: path.join(projectRoot, 'lib', 'service-catalog.ts'), out: path.join(libTempDir, 'service-catalog.js') },
      { src: path.join(projectRoot, 'lib', 'services-shared.ts'), out: path.join(libTempDir, 'services-shared.js') },
      { src: path.join(projectRoot, 'lib', 'service-seed-catalog.ts'), out: path.join(libTempDir, 'service-seed-catalog.js') },
      { src: path.join(projectRoot, 'lib', 'disposable-db-guard.ts'), out: path.join(libTempDir, 'disposable-db-guard.js') },
      { src: path.join(projectRoot, 'models', 'Payment.ts'), out: path.join(modelsTempDir, 'Payment.js') },
      { src: path.join(projectRoot, 'models', 'PaymentOrder.ts'), out: path.join(modelsTempDir, 'PaymentOrder.js') },
      { src: path.join(projectRoot, 'models', 'Service.ts'), out: path.join(modelsTempDir, 'Service.js') },
      { src: path.join(projectRoot, 'lib', 'service-seed.ts'), out: path.join(libTempDir, 'service-seed.js') },
      { src: path.join(projectRoot, 'lib', 'service-replacement.ts'), out: path.join(libTempDir, 'service-replacement.js') },
    ];

    for (const entry of files) {
      const sourceText = fs.readFileSync(entry.src, 'utf8');
      const transpiled = ts.transpileModule(sourceText, {
        fileName: entry.src,
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          moduleResolution: ts.ModuleResolutionKind.Node10,
          target: ts.ScriptTarget.ES2022,
          esModuleInterop: true,
          strict: true,
        },
      });
      fs.writeFileSync(entry.out, transpiled.outputText, 'utf8');
    }

    Module._resolveFilename = function resolveFromProjectRoot(
      request,
      parent,
      isMain,
      options
    ) {
      try {
        return originalResolveFilename.call(this, request, parent, isMain, options);
      } catch (error) {
        if (
          parent &&
          typeof parent.filename === 'string' &&
          parent.filename.startsWith(tempDir) &&
          !request.startsWith('.') &&
          !path.isAbsolute(request) &&
          !request.startsWith('node:')
        ) {
          return localRequire.resolve(request);
        }
        throw error;
      }
    };

    const seedLib = localRequire(path.join(libTempDir, 'service-seed.js'));
    const replacementLib = localRequire(path.join(libTempDir, 'service-replacement.js'));
    const serviceModelMod = localRequire(path.join(modelsTempDir, 'Service.js'));
    const paymentModelMod = localRequire(path.join(modelsTempDir, 'Payment.js'));
    const paymentOrderModelMod = localRequire(path.join(modelsTempDir, 'PaymentOrder.js'));
    const mongoose = localRequire('mongoose');
    return {
      seedLib,
      replacementLib,
      serviceModelMod,
      paymentModelMod,
      paymentOrderModelMod,
      mongoose,
      cleanup,
    };
  } catch (error) {
    cleanup();
    throw error;
  }
}

function parseCliArgs(argv) {
  let apply = false;
  let allowApprovedLocalDev = false;
  let confirmTarget = '';
  let uriEnv = '';
  let directUri = '';

  for (const arg of argv) {
    if (arg === '--apply') {
      apply = true;
    } else if (arg === '--dry-run') {
      apply = false;
    } else if (arg === '--allow-approved-local-dev') {
      allowApprovedLocalDev = true;
    } else if (arg.startsWith('--confirm-target=')) {
      confirmTarget = arg.slice('--confirm-target='.length).trim();
    } else if (arg.startsWith('--uri-env=')) {
      uriEnv = arg.slice('--uri-env='.length).trim();
    } else if (arg.startsWith('--uri=')) {
      directUri = arg.slice('--uri='.length).trim();
    } else {
      throw new Error(`Unsupported argument: ${arg}`);
    }
  }

  return { apply, allowApprovedLocalDev, confirmTarget, uriEnv, directUri };
}

async function main() {
  let loaded;
  let conn = null;

  try {
    const args = parseCliArgs(process.argv.slice(2));

    if (args.uriEnv === 'MONGODB_URI') {
      console.error('Refused: direct MONGODB_URI fallback is blocked.');
      process.exitCode = 1;
      return;
    }

    const rawUri = args.uriEnv ? process.env[args.uriEnv] : args.directUri;
    if (!rawUri) {
      console.error(
        'Missing target URI. Pass --uri-env=DISPOSABLE_MONGODB_URI or --uri=<loopback_uri>.'
      );
      process.exitCode = 1;
      return;
    }

    loaded = loadTranspiledReplacementModules();
    const {
      seedLib,
      replacementLib,
      serviceModelMod,
      paymentModelMod,
      paymentOrderModelMod,
      mongoose,
    } = loaded;

    const target = args.allowApprovedLocalDev
      ? replacementLib.validateApprovedLocalDevReplacementUri(rawUri)
      : seedLib.validateSeedTargetUri(rawUri, {
          requireDisposableName: true,
          primaryEnvUri: process.env.MONGODB_URI || '',
        });

    if (!target.ok) {
      console.error(`Target verification failed: ${target.reason}`);
      process.exitCode = 1;
      return;
    }

    if (args.apply && args.confirmTarget !== target.dbName) {
      console.error(
        `Apply mode requires explicit confirmation matching target database name: --confirm-target=${target.dbName}`
      );
      process.exitCode = 1;
      return;
    }

    conn = await mongoose.createConnection(target.uri, { autoIndex: false }).asPromise();
    const ServiceModel = conn.model('Service', serviceModelMod.ServiceSchema);
    const PaymentModel = conn.model('Payment', paymentModelMod.PaymentSchema);
    const PaymentOrderModel = conn.model('PaymentOrder', paymentOrderModelMod.PaymentOrderSchema);

    const repo = replacementLib.createMongooseServiceReplacementRepository(
      ServiceModel,
      PaymentModel,
      PaymentOrderModel
    );
    const result = await replacementLib.replaceServicesCatalog(repo, {
      apply: args.apply,
      confirmTargetDb: args.confirmTarget,
      expectedTargetDb: target.dbName,
    });

    console.log(
      JSON.stringify(
        {
          target: target.redacted,
          mode: result.mode,
          status: result.status,
          totalCatalogEntries: result.preflight.totalCatalogEntries,
          plannedInserts: result.preflight.plannedInserts.length,
          plannedUpdates: result.preflight.plannedUpdates.length,
          unchangedCount: result.unchangedCount,
          plannedObsoleteArchives: result.preflight.plannedObsoleteArchives.length,
          plannedObsoleteDeletes: result.preflight.plannedObsoleteDeletes.length,
          alreadyArchivedObsoleteCount: result.preflight.alreadyArchivedObsoleteCount,
          preservedCustomCount: result.preservedCustomCount,
          conflicts: result.preflight.conflicts.length,
          legacyCollisions: result.preflight.legacyCollisions.length,
          insertedCount: result.insertedCount,
          updatedCount: result.updatedCount,
          archivedObsoleteCount: result.archivedObsoleteCount,
          deletedObsoleteCount: result.deletedObsoleteCount,
          writeErrorsCount: result.writeErrors.length,
          blockReasons: result.preflight.blockReasons,
        },
        null,
        2
      )
    );

    if (!result.ok && args.apply) {
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(
      'Service replacement CLI error:',
      error instanceof Error ? error.message : 'Unexpected failure'
    );
    process.exitCode = 1;
  } finally {
    if (conn) {
      await conn.close().catch(() => undefined);
    }
    if (loaded) {
      loaded.cleanup();
    }
  }
}

void main();
