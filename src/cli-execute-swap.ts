import { runExecuteSwapCli } from './guard/oneshot.js';

runExecuteSwapCli(process.argv.slice(2), process.env).catch((err) => {
  console.error(
    'One-shot AssayGuard swap failed:',
    err instanceof Error ? err.message : String(err),
  );
  process.exit(1);
});
