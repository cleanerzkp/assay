import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runExecuteSwapCli } from '../src/guard/oneshot.js';

function isCliEntrypoint(metaUrl: string): boolean {
  const arg = process.argv[1];
  if (!arg) return false;
  try {
    return realpathSync(arg) === realpathSync(fileURLToPath(metaUrl));
  } catch {
    return pathToFileURL(resolve(arg)).href === metaUrl;
  }
}

if (isCliEntrypoint(import.meta.url)) {
  runExecuteSwapCli(process.argv.slice(2), process.env).catch((err) => {
    console.error(
      'One-shot AssayGuard swap failed:',
      err instanceof Error ? err.message : String(err),
    );
    process.exit(1);
  });
}
