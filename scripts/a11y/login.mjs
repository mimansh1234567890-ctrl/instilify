/** Signs in through the real form with a real mouse click. Shared by every probe. */
export async function signIn(page, APP, email, password) {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  await page.goto(`${APP}/login`, 9000);

  /* A browser profile that has never seen the app lands on /onboarding, and
     /login redirects there — `hasOnboarded` is false. Skipping it is what a
     person does; without this the probe reported "password field never
     appeared" on any fresh profile. */
  const onboarding = await page.evaluate(`
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
    for (let i = 0; i < 20; i++) {
      if (location.pathname.startsWith('/onboarding')) break;
      await sleep(500);
    }
    if (!location.pathname.startsWith('/onboarding')) return false;
    const skip = [...document.querySelectorAll('[tabindex="0"],button')]
      .find(b => /^skip$/i.test((b.textContent || '').replace(/\\s+/g, ' ').trim()));
    if (skip) { skip.click(); await sleep(2500); }
    return true;
  `);
  if (onboarding) await page.goto(`${APP}/login`, 9000);

  const filled = await page.evaluate(`
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
    const set = (el, v) => {
      const d = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value');
      d.set.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    let pass = null;
    for (let i = 0; i < 30; i++) {
      if (!location.pathname.startsWith('/login')) return { ok: true, already: true };
      pass = document.querySelector('input[type=password]');
      if (pass) break;
      await sleep(500);
    }
    if (!pass) return { ok: false, why: 'password field never appeared' };
    const mail = [...document.querySelectorAll('input')].find(i => i !== pass);
    set(mail, ${JSON.stringify(email)});
    set(pass, ${JSON.stringify(password)});
    await sleep(300);
    const pr = pass.getBoundingClientRect();
    const btn = [...document.querySelectorAll('[tabindex="0"],button')]
      .map(b => ({ b, r: b.getBoundingClientRect() }))
      .filter(x => x.r.top > pr.bottom && x.r.width > 200 && x.r.height >= 40)
      .sort((a, b) => a.r.top - b.r.top)[0];
    if (!btn) return { ok: false, why: 'no submit-shaped control below the password field' };
    return { ok: true, x: Math.round(btn.r.left + btn.r.width/2), y: Math.round(btn.r.top + btn.r.height/2) };
  `);

  if (!filled.ok) throw new Error('sign-in failed: ' + filled.why);
  if (!filled.already) {
    for (const type of ['mousePressed', 'mouseReleased'])
      await page.send('Input.dispatchMouseEvent', { type, x: filled.x, y: filled.y, button: 'left', clickCount: 1 });
    await page.evaluate(`
      const sleep = (ms) => new Promise(r => setTimeout(r, ms));
      for (let i = 0; i < 30; i++) { if (!location.pathname.startsWith('/login')) break; await sleep(500); }
      await sleep(2500); return 1;
    `);
  }

  const where = await page.evaluate(`return location.pathname;`);
  if (String(where).startsWith('/login')) throw new Error('still on /login after signing in');
  return where;
}
