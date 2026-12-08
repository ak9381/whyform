// Make one invite code for the hosted beta. Prints the code once; only its SHA-256 goes to the server.
// Usage: WHYFORM_APP_URL=https://whyform-app.<account>.workers.dev ADMIN_TOKEN=... node app-worker/scripts/invite.mjs
// The admin token is read from the environment and never written anywhere.
import { randomBytes, createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export const newCode = () => randomBytes(16).toString('hex'); // 128 random bits

async function main() {
  const { WHYFORM_APP_URL: base, ADMIN_TOKEN: token } = process.env;
  if (!base || !token) throw new Error('Set WHYFORM_APP_URL and ADMIN_TOKEN in the environment.');
  const code = newCode(), hash = createHash('sha256').update(code).digest('hex');
  const res = await fetch(new URL('/api/admin/invites', base), {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ hash }),
  });
  if (res.status !== 201) throw new Error(`The server said ${res.status}: ${(await res.text()).slice(0, 200)}`);
  console.log(`Invite code (shown once, give it to one person): ${code}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main().catch(e => { console.error(e.message); process.exit(1); });
