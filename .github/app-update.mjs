// Releases a new version of the desktop app when Electron, or a package inside the app, has been
// updated since the last release. Nothing else changes in that version.
//   node .github/app-update.mjs check            says whether a release is due, and its version
//   node .github/app-update.mjs apply 1.2.4      writes that version and its notes into the files
//   node .github/app-update.mjs notes 1.2.4      prints the release notes
// Used by app-updates.yml (which looks once a month) and build.yml (which builds and releases).
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';

// The files that end up in the app.
const APP = ['desktop', 'docs/web-app', 'docs/lib', 'conversation-collector-prompt.md', ':!desktop/test', ':!desktop/README.md'];
const TAG = 'v';
const DIR = 'desktop/';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1e8 }).trim();
const read = (file) => readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
function edit(file, from, to) {
  const before = read(file);
  const after = before.replace(from, to);
  if (after === before) throw new Error(`Could not update ${file}`);
  writeFileSync(file, after);
}
const current = () => JSON.parse(read(`${DIR}package.json`)).version;
const lastTag = () => git('describe', '--tags', '--abbrev=0', '--match', `${TAG}[0-9]*`);
// Electron, and the packages that go inside the app. Build and test tools are left out.
function inside(lock) {
  return new Map(Object.entries(JSON.parse(lock).packages)
    .filter(([name, info]) => name && (name === 'node_modules/electron' || !info.dev))
    .map(([name, info]) => [name.replace(/^.*node_modules\//, ''), info.version]));
}
function updates(tag) {
  const old = inside(git('show', `${tag}:${DIR}package-lock.json`));
  const now = inside(read(`${DIR}package-lock.json`));
  const names = [...new Set([...old.keys(), ...now.keys()])].filter((name) => old.get(name) !== now.get(name));
  return { electron: names.includes('electron') && now.get('electron'), names };
}
function changed(tag) {
  const { electron, names } = updates(tag);
  const others = names.length - (electron ? 1 : 0);
  return [electron && `Electron, which the app runs on, is now ${electron}`, others && `${electron ? 'the' : 'The'} libraries inside the app are up to date`].filter(Boolean).join(', and ') + '.';
}

function check() {
  const tag = lastTag();
  const version = current();
  if (tag !== TAG + version) return { why: `version ${version} has not been released yet (the last release is ${tag}), so the updates will go out with it` };
  const { names } = updates(tag);
  if (!names.length) return { why: `nothing inside the app has been updated since ${tag}` };
  // Someone's own changes may be unfinished. They, and the updates, wait for the next ordinary release.
  const own = git('log', `${tag}..HEAD`, '--format=%an%x09%(trailers:key=App-update,valueonly,separator=%x2C)%x09%h %s', '--', ...APP)
    .split('\n').filter(Boolean).map((line) => line.split('\t'))
    .filter(([author, trailer]) => author !== 'dependabot[bot]' && trailer !== 'yes').map((parts) => parts[2]);
  if (own.length) return { why: `the app has other changes that have not been released, so the updates will go out with them:\n${own.join('\n')}` };
  return { version: version.replace(/\d+$/, (n) => Number(n) + 1), why: `updated since ${tag}: ${names.join(', ')}` };
}

function apply(version) {
  const old = current();
  const what = changed(TAG + old);
  const at = new RegExp(`"version":(\\s*)"${old.replaceAll('.', '\\.')}"`);
  edit(`${DIR}package.json`, at, `"version":$1"${version}"`);
  // The lock file names it twice, at the top
  edit(`${DIR}package-lock.json`, at, `"version":$1"${version}"`);
  edit(`${DIR}package-lock.json`, at, `"version":$1"${version}"`);
  console.log(what);
}

const notes = () => changed(lastTag());

const [command, version] = process.argv.slice(2);
if (command === 'check') {
  const result = check();
  console.log(result.version ? `Releasing ${result.version}, ${result.why}` : `No release: ${result.why}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `version=${result.version || ''}\n`);
} else if (!/^\d+\.\d+\.\d+$/.test(version || '')) {
  throw new Error('Give the version, for example 1.2.4');
} else if (command === 'apply') apply(version);
else if (command === 'notes') console.log(notes(version));
else throw new Error(`Unknown command ${command}`);
