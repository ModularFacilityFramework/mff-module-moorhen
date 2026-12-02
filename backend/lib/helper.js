// Runs the root-owned file helper AS the signed-in user, always in the one
// fixed form the sudoers rule allows:
//     /usr/bin/sudo -n -u <user> -- /usr/local/libexec/mff-moorhen/moorhen-files
// No arguments; one JSON request line on standard input (helper/moorhen-files
// in this repo is the source of the installed copy). The kernel decides every
// access, and saved files belong to the user.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const HELPER = '/usr/local/libexec/mff-moorhen/moorhen-files';
const SUDO = '/usr/bin/sudo';
const TIMEOUT_MS = 20 * 1000;

let commandFor = user => [SUDO, ['-n', '-u', user, '--', HELPER]];

// Tests only: run a stand-in instead of sudo (the harness has no root).
function _setCommandForTests(fn) {
  commandFor = fn;
}

class HelperError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const STATUS = { denied: 403, outside: 403, refused: 403, not_found: 404, exists: 409, too_large: 413, invalid: 400, bad_name: 400, not_a_file: 400, not_a_folder: 400, not_supported: 400, empty: 400 };

// Is the installed helper what it should be: root-owned, not writable by
// anyone else, in a root-owned folder? (Module checkouts are not.)
function installed() {
  try {
    const f = fs.statSync(HELPER);
    const d = fs.statSync(path.dirname(HELPER));
    const safe = st => st.uid === 0 && (st.mode & 0o022) === 0;
    if (!f.isFile() || !safe(f) || !safe(d)) return { ok: false, reason: `${HELPER} is not root-owned or is writable by others.` };
    return { ok: true };
  } catch (_) {
    return { ok: false, reason: `The file helper is not installed (${HELPER}).` };
  }
}

function sudoProblem(stderr) {
  if (/password is required|a password is required|not allowed to execute|may not run sudo|is not in the sudoers|unknown user/i.test(stderr)) {
    return new HelperError(503, 'no_sudo_rule', 'The server does not let MFF open your files yet (sudo rule for the Moorhen file helper missing, or your account is not a facility account).');
  }
  return null;
}

function start(user, request) {
  const [cmd, args] = commandFor(user);
  const child = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'pipe'], env: { PATH: '/usr/bin:/bin' } });
  child.stdin.on('error', () => undefined);
  child.stdin.write(`${JSON.stringify(request)}\n`);
  return child;
}

function parseAnswer(line, stderr) {
  let obj;
  try {
    obj = JSON.parse(line);
  } catch (_) {
    throw sudoProblem(stderr) || new HelperError(502, 'helper_failed', `The file helper did not answer properly.${stderr ? ` ${stderr.trim().slice(0, 200)}` : ''}`);
  }
  if (!obj.ok) throw new HelperError(STATUS[obj.error] || 500, obj.error || 'error', obj.message || 'Refused.');
  return obj;
}

// A request with a JSON answer (ping, roots, list, write). `input` is the file
// body for "write".
function call(user, request, input) {
  return new Promise((resolve, reject) => {
    const child = start(user, request);
    let out = '';
    let err = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), TIMEOUT_MS);
    child.stdout.on('data', c => { out += c; });
    child.stderr.on('data', c => { err += c; });
    child.on('error', e => {
      clearTimeout(timer);
      reject(new HelperError(503, 'no_sudo', `Cannot start sudo: ${e.message}`));
    });
    child.on('close', () => {
      clearTimeout(timer);
      try {
        resolve(parseAnswer(out.split('\n')[0], err));
      } catch (e) {
        reject(e);
      }
    });
    if (input) child.stdin.end(input);
    else child.stdin.end();
  });
}

// "read": resolves with { header, stream } once the helper has answered;
// the file's bytes follow on `stream`.
function openRead(user, request) {
  return new Promise((resolve, reject) => {
    const child = start(user, request);
    child.stdin.end();
    let err = '';
    let buf = Buffer.alloc(0);
    let done = false;
    child.stderr.on('data', c => { err += c; });
    child.on('error', e => {
      if (!done) {
        done = true;
        reject(new HelperError(503, 'no_sudo', `Cannot start sudo: ${e.message}`));
      }
    });
    const onData = chunk => {
      buf = Buffer.concat([buf, chunk]);
      const nl = buf.indexOf(10);
      if (nl < 0) {
        if (buf.length > 65536) child.kill('SIGKILL');
        return;
      }
      child.stdout.off('data', onData);
      child.stdout.pause();
      done = true;
      try {
        const header = parseAnswer(buf.slice(0, nl).toString('utf8'), err);
        const rest = buf.slice(nl + 1);
        if (rest.length) child.stdout.unshift(rest);
        resolve({ header, stream: child.stdout, kill: () => child.kill('SIGKILL') });
      } catch (e) {
        child.kill('SIGKILL');
        reject(e);
      }
    };
    child.stdout.on('data', onData);
    child.on('close', () => {
      if (!done) {
        done = true;
        try {
          parseAnswer(buf.toString('utf8').split('\n')[0], err);
          reject(new HelperError(502, 'helper_failed', 'The file helper stopped early.'));
        } catch (e) {
          reject(e);
        }
      }
    });
  });
}

module.exports = { HELPER, installed, call, openRead, HelperError, _setCommandForTests };
