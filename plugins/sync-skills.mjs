import assert from 'node:assert/strict';
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

async function files(directory, prefix = '') {
  const result = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const relative = join(prefix, entry.name);
    if (entry.isDirectory()) result.push(...await files(join(directory, entry.name), relative));
    else if (entry.isFile()) result.push(relative);
    else throw new Error(`Only regular files and directories may be bundled: ${relative}`);
  }
  return result.sort();
}

function bundled(contents, setup) {
  const skill = contents.toString('utf8');
  const start = '<!-- talus:portable-setup:start -->';
  const end = '<!-- talus:portable-setup:end -->';
  assert.ok(skill.includes('## Quick Start\n'), 'The Talus skill Quick Start heading is missing');
  assert.equal(skill.split(start).length, 2, 'The portable setup start marker must occur exactly once');
  assert.equal(skill.split(end).length, 2, 'The portable setup end marker must occur exactly once');
  const heading = skill.indexOf('## Quick Start\n');
  const first = skill.indexOf(start), last = skill.indexOf(end);
  const nextHeading = skill.indexOf('\n## ', heading + '## Quick Start\n'.length);
  assert.ok(first > heading && last > first && (nextHeading === -1 || last < nextHeading),
    'The portable setup markers must be ordered inside Quick Start');
  return Buffer.from(skill.slice(0, first) + setup.trim() + skill.slice(last + end.length));
}

// Both plugin packages are copied into host-managed caches. Keep them portable
// by generating regular files from one skill, license and brand mark.
export async function syncSkill(pluginRoot, iconPath) {
  const repo = fileURLToPath(new URL('../', import.meta.url));
  const root = fileURLToPath(pluginRoot);
  const source = join(repo, 'skills/talus');
  const target = join(root, 'skills/talus');
  const setup = await readFile(join(root, 'scripts/skill-configuration.md'), 'utf8');
  const assets = [
    [join(repo, 'LICENSE'), join(root, 'LICENSE')],
    [join(repo, 'frontend/favicon.svg'), join(root, iconPath)],
  ];
  const check = process.argv[2] === '--check';
  if (process.argv.length > (check ? 3 : 2)) {
    throw new Error('Usage: node scripts/sync-skills.mjs [--check]');
  }

  // Verify the source before replacing the generated copy, including symlinks.
  const sourceFiles = await files(source);
  for (const [from] of assets) await readFile(from);
  // Validate and construct the replacement before removing the existing bundle.
  const bundledSkill = bundled(await readFile(join(source, 'SKILL.md')), setup);
  if (check) {
    assert.deepEqual(await files(target), sourceFiles, 'Bundled skill file list differs; run the plugin sync script');
    for (const file of sourceFiles) {
      const expected = file === 'SKILL.md' ? bundledSkill : await readFile(join(source, file));
      assert.deepEqual(await readFile(join(target, file)), expected,
        `${file} differs; run the plugin sync script`);
    }
    for (const [from, to] of assets) {
      assert.deepEqual(await readFile(to), await readFile(from), `${to} differs; run the plugin sync script`);
    }
    console.log('Bundled Talus skill, license and icon match their sources.');
  } else {
    await rm(target, { recursive: true, force: true });
    await mkdir(target, { recursive: true });
    await cp(source, target, { recursive: true });
    await writeFile(join(target, 'SKILL.md'), bundledSkill);
    for (const [from, to] of assets) await cp(from, to);
    console.log('Synced the complete Talus skill, license and icon.');
  }
}
