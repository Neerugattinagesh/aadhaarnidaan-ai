/**
 * Add or update a login account.
 *   npm run add-user -- name@dept.gov.in "Full Name" [Role]
 * Asks for the password twice without showing it. Stores only a scrypt hash in server/users.json.
 * Remove an account:  npm run add-user -- name@dept.gov.in --remove
 */
import fs from 'node:fs';
import { EMAIL_RE, USERS_FILE, hashPassword, readUsers } from '../server/authLocal.mjs';

const [emailArg, nameArg, roleArg] = process.argv.slice(2);
const email = String(emailArg ?? '').trim().toLowerCase();
if (!EMAIL_RE.test(email)) { console.error('Usage: npm run add-user -- name@dept.gov.in "Full Name" [Role]\n(The first value must be a valid email address.)'); process.exit(1); }
const users = readUsers();

if (nameArg === '--remove') {
  const left = users.filter((u) => u.email !== email);
  fs.writeFileSync(USERS_FILE, JSON.stringify(left, null, 2));
  console.log(left.length < users.length ? `Removed ${email}.` : `${email} had no account.`); process.exit(0);
}

function ask(prompt) {
  return new Promise((resolve) => {
    const out = process.stdout, inp = process.stdin; let s = '';
    out.write(prompt);
    if (!inp.isTTY) { let all = ''; inp.on('data', (c) => (all += c)); inp.on('end', () => resolve(all.split(/\r?\n/)[0])); return; }
    inp.setRawMode(true); inp.resume(); inp.setEncoding('utf8');
    const on = (ch) => {
      if (ch === '\r' || ch === '\n') { inp.setRawMode(false); inp.pause(); inp.off('data', on); out.write('\n'); resolve(s); }
      else if (ch === '\u0003') { out.write('\n'); process.exit(1); }
      else if (ch === '\u0008' || ch === '\u007f') { if (s) { s = s.slice(0, -1); out.write('\b \b'); } }
      else { s += ch; out.write('*'); }
    };
    inp.on('data', on);
  });
}

const pw = await ask(`Password for ${email} (at least 8 characters, with a letter and a number): `);
if (pw.length < 8 || !/[A-Za-z]/.test(pw) || !/\d/.test(pw)) { console.error('Password must be at least 8 characters and include a letter and a number.'); process.exit(1); }
if ((await ask('Type it again: ')) !== pw) { console.error('The two passwords do not match. Nothing saved.'); process.exit(1); }

const { salt, hash } = hashPassword(pw);
const prev = users.find((u) => u.email === email);
const rec = { email, name: nameArg || prev?.name || email.split('@')[0], role: roleArg || prev?.role || 'Analyst', salt, hash, updated: new Date().toISOString() };
fs.writeFileSync(USERS_FILE, JSON.stringify([...users.filter((u) => u.email !== email), rec], null, 2));
console.log(`${prev ? 'Updated' : 'Added'} ${email} (${rec.name}, ${rec.role}). You can sign in now.`);
