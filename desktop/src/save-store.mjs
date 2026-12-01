/** Filesystem mirror bridge for the Steam desktop shell, matching the exact four-method
 * surface native-shell.mjs expects (writeFile, readFile, rename, readdir) while strictly
 * jailing all I/O inside the OS Steam Auto-Cloud save root and refusing symlinks. */
import { lstat, mkdir, readdir as fsReaddir, readFile as fsReadFile, rename as fsRename, writeFile as fsWriteFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { resolveJailedPath } from './save-paths.mjs';

export const ALLOWED_DIRECTORY = 'LIBRARY';
export const MAX_SAVE_BYTES = 8 * 1024 * 1024;

function assertAllowedDirectory(directory, label = 'directory') {
  if (directory !== ALLOWED_DIRECTORY) throw new Error(`Unsupported ${label}: ${String(directory)}`);
}

async function assertNoSymlinks(rootDir, targetPath) {
  const root = path.resolve(rootDir);
  const rel = path.relative(root, targetPath);
  if (rel.startsWith('..') || path.isAbsolute(rel)) throw new Error('Path escapes save root');
  let current = root;
  try {
    if ((await lstat(current)).isSymbolicLink()) throw new Error('Refusing symlink save root');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (!rel) return;
  for (const part of rel.split(path.sep)) {
    current = path.join(current, part);
    try {
      if ((await lstat(current)).isSymbolicLink()) throw new Error(`Refusing symlink: ${part}`);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      break;
    }
  }
}

async function renameWithRetry(from, to) {
  let lastError = null;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      await fsRename(from, to);
      return;
    } catch (error) {
      lastError = error;
      if (error?.code !== 'EPERM' && error?.code !== 'EBUSY') throw error;
      await new Promise(resolve => setTimeout(resolve, 25 * (attempt + 1)));
    }
  }
  throw lastError;
}

export function createDesktopSaveStore({ rootDir, maxBytes = MAX_SAVE_BYTES } = {}) {
  const root = path.resolve(rootDir);
  return {
    rootDir: root,
    async writeFile({ path: relPath, data, directory, encoding = 'utf8', recursive = false } = {}) {
      assertAllowedDirectory(directory);
      if (encoding !== 'utf8') throw new Error(`Unsupported encoding: ${String(encoding)}`);
      if (typeof data !== 'string') throw new Error('Save data must be a string');
      if (Buffer.byteLength(data, 'utf8') > maxBytes) throw new Error('Save data exceeds maximum allowed size');
      const target = resolveJailedPath(root, relPath);
      await assertNoSymlinks(root, target);
      if (recursive) await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
      await assertNoSymlinks(root, target);
      await fsWriteFile(target, data, { encoding: 'utf8', mode: 0o600 });
      return { uri: pathToFileURL(target).href };
    },
    async readFile({ path: relPath, directory, encoding = 'utf8' } = {}) {
      assertAllowedDirectory(directory);
      if (encoding !== 'utf8') throw new Error(`Unsupported encoding: ${String(encoding)}`);
      const target = resolveJailedPath(root, relPath);
      await assertNoSymlinks(root, target);
      const stat = await lstat(target);
      if (!stat.isFile()) throw new Error('Save target is not a regular file');
      if (stat.size > maxBytes) throw new Error('Save file exceeds maximum allowed size');
      const data = await fsReadFile(target, 'utf8');
      return { data };
    },
    async rename({ from, to, directory, toDirectory } = {}) {
      assertAllowedDirectory(directory, 'directory');
      assertAllowedDirectory(toDirectory ?? directory, 'toDirectory');
      const source = resolveJailedPath(root, from);
      const target = resolveJailedPath(root, to);
      await assertNoSymlinks(root, source);
      await assertNoSymlinks(root, target);
      await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
      await renameWithRetry(source, target);
      return {};
    },
    async readdir({ path: relPath = '', directory } = {}) {
      assertAllowedDirectory(directory);
      const target = resolveJailedPath(root, relPath, { allowEmpty: true });
      await assertNoSymlinks(root, target);
      const entries = await fsReaddir(target, { withFileTypes: true });
      return {
        files: entries
          .filter(entry => entry.isFile() && !entry.isSymbolicLink())
          .map(entry => ({ name: entry.name, type: 'file' })),
      };
    },
  };
}
