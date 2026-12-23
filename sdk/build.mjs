// Builds the SDK and puts the package in public/sdk, so it can be installed from this site.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const here = import.meta.dirname, root = join(here, '..'), out = join(root, 'public', 'sdk');
rmSync(join(here, 'dist'), { recursive: true, force: true });
mkdirSync(out, { recursive: true });
copyFileSync(join(root, 'LICENSE'), join(here, 'LICENSE')); // npm packs it with the SDK
execFileSync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc'), '-p', join(here, 'tsconfig.json')], { stdio: 'inherit' });
execFileSync('npm', ['pack', '--pack-destination', `"${out}"`, '--silent'], { cwd: here, stdio: 'inherit', shell: true });
for (const f of ['test-key.mjs', 'agent.mjs']) copyFileSync(join(here, 'examples', f), join(out, f));
