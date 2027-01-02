import fs from 'node:fs';
import Module, { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

function loadTranspiledLibModules() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'celestials-smtp-cli-'));
  const libTempDir = path.join(tempDir, 'lib');
  const localRequire = createRequire(path.join(projectRoot, 'package.json'));
  const originalResolveFilename = Module._resolveFilename;

  const cleanup = () => {
    Module._resolveFilename = originalResolveFilename;
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors on temp files
    }
  };

  try {
    fs.mkdirSync(libTempDir, { recursive: true });
    fs.writeFileSync(path.join(tempDir, 'package.json'), '{"type":"commonjs"}\n', 'utf8');

    const sourceFiles = [
      'password-policy.ts',
      'validation.ts',
      'email.ts',
      'smtp-test-cli.ts',
    ];

    for (const fileName of sourceFiles) {
      const srcPath = path.join(projectRoot, 'lib', fileName);
      const sourceText = fs.readFileSync(srcPath, 'utf8');
      const transpiled = ts.transpileModule(sourceText, {
        fileName: srcPath,
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          moduleResolution: ts.ModuleResolutionKind.Node10,
          target: ts.ScriptTarget.ES2022,
          esModuleInterop: true,
          strict: true,
        },
      });
      const outPath = path.join(libTempDir, fileName.replace(/\.ts$/, '.js'));
      fs.writeFileSync(outPath, transpiled.outputText, 'utf8');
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

    const smtpCli = localRequire(path.join(libTempDir, 'smtp-test-cli.js'));
    return { smtpCli, cleanup };
  } catch (error) {
    cleanup();
    throw error;
  }
}

async function main() {
  const cliArgs = process.argv.slice(2);
  const { smtpCli, cleanup } = loadTranspiledLibModules();

  try {
    // Reject invalid/missing recipient before touching .env.local or SMTP
    try {
      smtpCli.parseSingleTestRecipient(cliArgs);
    } catch {
      const outcome = await smtpCli.runManualSmtpTest(cliArgs);
      console.error(outcome.message);
      process.exitCode = 1;
      return;
    }

    const envLocalPath = path.join(projectRoot, '.env.local');
    let envForRun = { ...process.env };
    if (fs.existsSync(envLocalPath)) {
      const rawEnvContent = fs.readFileSync(envLocalPath, 'utf8');
      envForRun = smtpCli.parseEnvContent(rawEnvContent, process.env);
    }

    const outcome = await smtpCli.runManualSmtpTest(cliArgs, { env: envForRun });
    if (outcome.ok) {
      console.log(outcome.message);
      process.exitCode = 0;
    } else {
      console.error(outcome.message);
      process.exitCode = 1;
    }
  } finally {
    cleanup();
  }
}

void main();
