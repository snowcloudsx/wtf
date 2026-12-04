import crypto from 'node:crypto';
import readline from 'node:readline/promises';

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const user = (await rl.question('Proxy username: ')).trim();
rl.close();
if (!/^[a-zA-Z0-9_-]{3,32}$/.test(user)) {
  console.error('Use a 3–32 character username with letters, numbers, _ or -.');
  process.exitCode = 1;
} else {
  const password = crypto.randomBytes(24).toString('base64url');
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 32).toString('hex');
  console.log(`Username: ${user}`);
  console.log(`Password: ${password}`);
  console.log(`PROXY_CREDENTIAL=${user}:${salt}:${hash}`);
}
