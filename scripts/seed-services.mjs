import fs from 'node:fs';
import Module, { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

function loadTranspiledSeedModules() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'celestials-seed-cli-'));
  const libTempDir = path.join(tempDir, 'lib');
  const modelsTempDir = path.join(tempDir, 'models');
  const localRequire = createRequire(path.join(projectRoot, 'package.json'));
  const originalResolveFilename = Module._resolveFilename;

  const cleanup = () => {
    Module._resolveFilename = originalResolveFilename;
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors on temporary directory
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
      { src: path.join(projectRoot, 'models', 'Service.ts'), out: path.join(modelsTempDir, 'Service.js') },
      { src: path.join(projectRoot, 'lib', 'service-seed.ts'), out: path.join(libTempDir, 'service-seed.js') },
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
    const serviceModelMod = localRequire(path.join(modelsTempDir, 'Service.js'));
    const mongoose = localRequire('mongoose');
    return { seedLib, serviceModelMod, mongoose, cleanup };
  } catch (error) {
    cleanup();
    throw error;
  }
}

function parseCliArgs(argv) {
  let apply = false;
  let ensureIndexes = false;
  let confirmTarget = '';
  let uriEnv = '';
  let directUri = '';

  for (const arg of argv) {
    if (arg === '--apply') {
      apply = true;
    } else if (arg === '--dry-run') {
      apply = false;
    } else if (arg === '--ensure-indexes') {
      ensureIndexes = true;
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

  return { apply, ensureIndexes, confirmTarget, uriEnv, directUri };
}

async function main() {
  let loaded;
  let conn = null;

  try {
    const args = parseCliArgs(process.argv.slice(2));

    if (args.uriEnv === 'MONGODB_URI') {
      console.error('Refused: direct MONGODB_URI fallback is blocked during this phase.');
      process.exitCode = 1;
      return;
    }

    const rawUri = args.uriEnv ? process.env[args.uriEnv] : args.directUri;
    if (!rawUri) {
      console.error(
        'Missing target URI. Pass --uri-env=DISPOSABLE_MONGODB_URI or --uri=<loopback_disposable_uri>.'
      );
      process.exitCode = 1;
      return;
    }

    loaded = loadTranspiledSeedModules();
    const { seedLib, serviceModelMod, mongoose } = loaded;

    const target = seedLib.validateSeedTargetUri(rawUri, {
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

    conn = await mongoose.createConnection(target.uri).asPromise();
    const ServiceModel = conn.model('Service', serviceModelMod.ServiceSchema);

    if (args.ensureIndexes) {
      await seedLib.ensureServiceSeedIndexes(ServiceModel);
    }

    const repo = seedLib.createMongooseServiceSeedRepository(ServiceModel);
    const result = await seedLib.seedServices(repo, {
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
          existingIds: result.preflight.existingIds.length,
          legacyMatches: result.preflight.legacyMatches.length,
          conflicts: result.preflight.conflicts.length,
          insertedCount: result.insertedCount,
          matchedExistingCount: result.matchedExistingCount,
          writeErrorsCount: result.writeErrors.length,
          indexStatus: result.preflight.indexStatus,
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
      'Service seed CLI error:',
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
