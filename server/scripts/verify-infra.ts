/**
 * Does the storage and email infrastructure actually work?
 *
 * Both code paths existed and neither had ever run: without credentials the
 * app fell back to local disk, and an empty SMTP_USER meant nothing was sent.
 * MinIO and Mailpit remove the credential problem, so the paths that will run
 * in production can be exercised here.
 *
 * This proves the *code* works against a real S3 API and a real SMTP server.
 * It does not prove anything about AWS or a production mail relay — those are
 * different endpoints with different credentials, and this says so rather than
 * implying otherwise.
 */
import { S3Client, HeadObjectCommand } from '@aws-sdk/client-s3';

const API = 'http://localhost:3001/api';
const MAILPIT = 'http://localhost:8025';

let pass = 0;
let fail = 0;

function check(name: string, ok: boolean, detail = '') {
  if (ok) {
    pass++;
    console.log(`  ✓ ${name}${detail ? ` — ${detail}` : ''}`);
  } else {
    fail++;
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

async function api(path: string, o: any = {}) {
  const r = await fetch(`${API}${path}`, {
    method: o.method ?? 'GET',
    headers: {
      ...(o.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...(o.token && { Authorization: `Bearer ${o.token}` }),
    },
    ...(o.body !== undefined && { body: o.body instanceof FormData ? o.body : JSON.stringify(o.body) }),
  });
  let j: any = null;
  try {
    j = await r.json();
  } catch {
    /* none */
  }
  return { status: r.status, body: j };
}

const stamp = Date.now();

async function main() {
  console.log('\n════ INFRASTRUCTURE CHECK ════\n');

  // ── SMTP ────────────────────────────────────────────────────────────
  console.log('Email (Mailpit)');
  const before = await fetch(`${MAILPIT}/api/v1/messages?limit=1`).then((r) => r.json());
  const countBefore = before.messages_count ?? 0;

  const email = `infra-${stamp}@example.com`;
  const reg = await api('/auth/register', {
    method: 'POST',
    body: { email, password: 'Str0ng!Passw0rd#2026', name: 'Infra Check', role: 'CREATOR' },
  });
  check('registration succeeds', reg.status === 201 || reg.status === 200, `HTTP ${reg.status}`);

  // The welcome mail is sent without blocking the response, so give it a beat.
  await new Promise((r) => setTimeout(r, 2500));

  const after = await fetch(`${MAILPIT}/api/v1/messages?limit=20`).then((r) => r.json());
  const mine = (after.messages ?? []).find((m: any) =>
    (m.To ?? []).some((t: any) => t.Address === email),
  );
  check(
    'a real message reached the SMTP server',
    !!mine,
    mine ? `"${mine.Subject}"` : `${after.messages_count ?? 0} total, was ${countBefore}`,
  );
  if (mine) {
    check('it is addressed to the user who registered', mine.To[0].Address === email, mine.To[0].Address);
    check('it has a from address', !!mine.From?.Address, mine.From?.Address);
  }

  // ── S3 ──────────────────────────────────────────────────────────────
  console.log('\nFile storage (MinIO over the S3 API)');
  const token = reg.body?.accessToken;

  // A real 1×1 PNG. The upload allowlist rejects text/plain, correctly — it is
  // a security control, not an obstacle to work around, so this sends a type
  // the product actually accepts.
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  );
  const body = new FormData();
  body.append('file', new Blob([png], { type: 'image/png' }), 'infra-check.png');
  const up = await api('/uploads', { method: 'POST', token, body });
  check('upload accepted', up.status === 201 || up.status === 200, `HTTP ${up.status}: ${JSON.stringify(up.body).slice(0, 120)}`);

  const file = up.body;
  if (file?.id) {
    check('a signed URL comes back', !!file.url, String(file.url).slice(0, 60) + '…');

    // Fetch it the way a client would.
    const fetched = await fetch(file.url);
    const bytes = Buffer.from(await fetched.arrayBuffer());
    check(
      'the signed URL serves the real bytes',
      bytes.equals(png),
      `${fetched.status}, ${bytes.length} bytes`,
    );

    // And prove the object is genuinely in the bucket, not on local disk.
    const s3 = new S3Client({
      region: 'ap-south-1',
      endpoint: 'http://localhost:9000',
      forcePathStyle: true,
      credentials: { accessKeyId: 'instilify', secretAccessKey: 'instilify_dev_2026' },
    });
    try {
      const key = new URL(file.url).pathname.replace('/instilify-uploads/', '');
      const head = await s3.send(
        new HeadObjectCommand({ Bucket: 'instilify-uploads', Key: decodeURIComponent(key) }),
      );
      check('the object exists in the bucket', (head.ContentLength ?? 0) > 0, `${head.ContentLength} bytes in S3`);
    } catch (e) {
      check('the object exists in the bucket', false, (e as Error).message);
    }

    const refreshed = await api(`/uploads/${file.id}/url`, { token });
    check('a fresh signed URL can be issued', refreshed.status === 200 && !!refreshed.body?.url, `HTTP ${refreshed.status}`);
  }

  console.log(`\n════ ${pass} passed, ${fail} failed ════`);
  console.log('NOT PROVEN: AWS/R2 in production, or a real mail relay. Different');
  console.log('endpoints and credentials — this only shows the code is correct.');
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error('\naborted:', e);
  process.exit(2);
});
