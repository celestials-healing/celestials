import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

const DB_INTEGRATION_TESTS = new Set([
  'email-verification-db.disposable.test.js',
  'mongoose9-integration.test.js',
  'payment-model.test.js',
  'service-replacement-db.disposable.test.js',
  'service-seed-db.disposable.test.js',
  'services-checkout-db.disposable.test.js',
]);

function collectFilesRecursive(dir, predicate) {
  const results = [];
  if (!fs.existsSync(dir)) return results;

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFilesRecursive(fullPath, predicate));
    } else if (predicate(fullPath, entry.name)) {
      results.push(fullPath);
    }
  }
  return results;
}

function runCommand(cmd, args, env) {
  const result = spawnSync(cmd, args, {
    cwd: projectRoot,
    env,
    stdio: 'inherit',
  });
  return typeof result.status === 'number' ? result.status : 1;
}

function toPosixPath(p) {
  return p.replace(/\\/g, '/');
}

function main() {
  const cliArgs = process.argv.slice(2);
  const includeDb = cliArgs.includes('--db');
  const includeAll = cliArgs.includes('--all');
  const filterTokens = cliArgs.filter((arg) => !arg.startsWith('--'));

  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'celestials-tests-'));
  const buildDir = path.join(tempRoot, 'build');
  const tsconfigPath = path.join(tempRoot, 'tsconfig.tests.json');
  const aliasHookPath = path.join(tempRoot, 'register-alias.cjs');

  const cleanup = () => {
    try {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    } catch {
      // Best-effort cleanup of temporary compiled test output
    }
  };

  try {
    fs.mkdirSync(buildDir, { recursive: true });
    // Prevent Node from walking up past os.tmpdir() looking for a parent package.json
    fs.writeFileSync(path.join(buildDir, 'package.json'), '{"type":"commonjs"}\n', 'utf8');

    const testTsConfig = {
      compilerOptions: {
        target: 'ES2022',
        module: 'commonjs',
        moduleResolution: 'node',
        lib: ['dom', 'dom.iterable', 'esnext'],
        strict: true,
        esModuleInterop: true,
        skipLibCheck: true,
        resolveJsonModule: true,
        jsx: 'react-jsx',
        baseUrl: toPosixPath(projectRoot),
        paths: {
          '@/*': ['*'],
        },
        rootDir: toPosixPath(projectRoot),
        outDir: toPosixPath(buildDir),
        noEmit: false,
      },
      include: [`${toPosixPath(projectRoot)}/tests/**/*.ts`],
    };

    fs.writeFileSync(tsconfigPath, JSON.stringify(testTsConfig, null, 2), 'utf8');

    const registerAliasSource = [
      "const Module = require('module');",
      "const path = require('path');",
      `const BUILD_ROOT = ${JSON.stringify(buildDir)};`,
      'const origResolveFilename = Module._resolveFilename;',
      'Module._resolveFilename = function (request, parent, isMain, options) {',
      '  let mappedRequest = request;',
      "  if (typeof request === 'string' && request.startsWith('@/')) {",
      '    mappedRequest = path.join(BUILD_ROOT, request.slice(2));',
      '  }',
      '  return origResolveFilename.call(this, mappedRequest, parent, isMain, options);',
      '};',
      '',
    ].join('\n');

    fs.writeFileSync(aliasHookPath, registerAliasSource, 'utf8');

    const tscCliPath = path.join(projectRoot, 'node_modules', 'typescript', 'bin', 'tsc');
    execFileSync(process.execPath, [tscCliPath, '-p', tsconfigPath], {
      cwd: projectRoot,
      stdio: 'inherit',
    });

    const compiledTestsDir = path.join(buildDir, 'tests');
    const allCompiledTests = collectFilesRecursive(compiledTestsDir, (_full, name) =>
      name.endsWith('.test.js')
    ).sort();

    let unitTests = allCompiledTests.filter(
      (filePath) => !DB_INTEGRATION_TESTS.has(path.basename(filePath))
    );
    let dbTests = allCompiledTests.filter((filePath) =>
      DB_INTEGRATION_TESTS.has(path.basename(filePath))
    );

    if (filterTokens.length > 0) {
      const matchesFilter = (filePath) =>
        filterTokens.some((token) =>
          path.basename(filePath).toLowerCase().includes(token.toLowerCase())
        );
      unitTests = unitTests.filter(matchesFilter);
      dbTests = dbTests.filter(matchesFilter);
    }

    const nodeModulesPath = path.join(projectRoot, 'node_modules');
    const baseEnv = {
      ...process.env,
      NODE_PATH: process.env.NODE_PATH
        ? `${nodeModulesPath}${path.delimiter}${process.env.NODE_PATH}`
        : nodeModulesPath,
      MONGODB_URI: process.env.MONGODB_URI || 'mongodb://127.0.0.1:1/never_connects_mock',
      JWT_SECRET:
        process.env.JWT_SECRET || 'test_secret_never_used_in_prod_123456',
    };

    if (!includeDb || includeAll) {
      if (unitTests.length === 0) {
        console.error('No unit tests matched the given filter.');
        process.exitCode = 1;
        return;
      }
      const status = runCommand(
        process.execPath,
        ['--require', aliasHookPath, '--test', ...unitTests],
        baseEnv
      );
      if (status !== 0) {
        process.exitCode = status;
        return;
      }
    }

    if (includeDb || includeAll) {
      const ts = Date.now().toString(36);
      for (let i = 0; i < dbTests.length; i += 1) {
        const dbTestFile = dbTests[i];
        const disposableEnv = {
          ...baseEnv,
          CELESTIALS_RUN_DISPOSABLE_DB_TESTS: '1',
          DISPOSABLE_MONGODB_URI: `mongodb://127.0.0.1:27017/celestials_temp_test_db${i}_${process.pid}_${ts}`,
        };
        const status = runCommand(
          process.execPath,
          ['--require', aliasHookPath, '--test', dbTestFile],
          disposableEnv
        );
        if (status !== 0) {
          process.exitCode = status;
          return;
        }
      }
    }
  } finally {
    cleanup();
  }
}

main();
