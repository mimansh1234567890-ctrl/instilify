import { attach } from './cdp.mjs';
import { signIn } from './login.mjs';
import { writeFileSync } from 'fs';

/**
 * The accessibility certification instrument.
 *
 * Every focus measurement below comes from a dispatched Tab key, never from
 * el.focus() — a programmatic focus does not put Chrome into :focus-visible,
 * and a probe built on it reports a missing ring on an app that has one.
 */

const APP = 'http://localhost:8081';
const argv = process.argv.slice(2);

/**
 * `--signed-out` audits the routes only a signed-out person can reach.
 *
 * /login, /register, /onboarding and /forgot-password redirect away when there
 * is a session, so measuring them signed in captures a blank frame mid-redirect
 * — 0 controls, 0 headings, which reads as a defect and is not one. They get
 * their own pass with the session cleared instead of being dropped.
 */
const signedOut = argv.includes('--signed-out');
const [email, password, ...routes] = argv.filter((a) => a !== '--signed-out');
const AA_MIN = 44;          // WCAG 2.5.8 / platform target size
const RING_MIN = 3;         // WCAG 1.4.11 non-text contrast, for the focus indicator

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

/**
 * A fresh tab, signed in.
 *
 * Over a hundred routes one tab stops answering CDP — 42 routes in a row
 * failed on Page.navigate in one run while Metro was still serving in under a
 * second, so it is the tab that gives out, not the machine. Rather than
 * dropping those routes, a route that fails gets a new tab and one more go.
 */
async function newPage() {
  const p = await attach();
  for (const d of ['Page', 'Runtime', 'DOM']) await p.send(d + '.enable');
  await p.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  if (signedOut) {
    await p.goto(APP + '/login', 6000);
    await p.evaluate(`try { localStorage.clear(); } catch {} return 1;`);
    await p.goto(APP + '/login', 6000);
  } else {
    await signIn(p, APP, email, password);
  }
  return p;
}

let page = await newPage();
console.log(signedOut ? 'signed out' : 'signed in');

async function tab() {
  for (const type of ['keyDown', 'keyUp'])
    await page.send('Input.dispatchKeyEvent', { type, key: 'Tab', code: 'Tab',
      windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9, text: type === 'keyDown' ? '\t' : undefined });
  await sleep(80);
}

/** Shared helpers injected into the page for every measurement below. */
const HELPERS = `
  const lum = (r,g,b) => { const f = v => { v/=255; return v<=0.03928 ? v/12.92 : Math.pow((v+0.055)/1.055,2.4); };
    return 0.2126*f(r)+0.7152*f(g)+0.0722*f(b); };
  const parse = (c) => { const m = /rgba?\\(([^)]+)\\)/.exec(c); if (!m) return null;
    const p = m[1].split(',').map(Number); return p.length>=3 ? p : null; };
  const ratio = (c1, c2) => { const a = parse(c1), b = parse(c2); if (!a||!b) return null;
    const l1 = lum(a[0],a[1],a[2]), l2 = lum(b[0],b[1],b[2]);
    return (Math.max(l1,l2)+0.05)/(Math.min(l1,l2)+0.05); };
  /* What is actually painted behind an element: walk up until something is
     not transparent. A ring's contrast is against what it sits on. */
  const groundOf = (el) => { let n = el;
    while (n && n !== document.documentElement) {
      const bg = getComputedStyle(n).backgroundColor;
      const p = parse(bg);
      if (p && (p.length < 4 || p[3] > 0.5)) return bg;
      n = n.parentElement; }
    return getComputedStyle(document.body).backgroundColor; };
  /* An icon-font glyph is not a name. Private Use Area codepoints reach a
     screen reader as nothing a person can act on. */
  const stripGlyphs = (s) => s.replace(/[\\uE000-\\uF8FF]/g, '').replace(/\\s+/g,' ').trim();
  const nameOf = (el) => stripGlyphs(
    el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('placeholder')
    || (el.textContent || ''));
  const visible = (el) => { const s = getComputedStyle(el);
    if (s.display==='none'||s.visibility==='hidden'||Number(s.opacity)===0) return false;
    const r = el.getBoundingClientRect(); return r.width>0 && r.height>0; };
`;

/**
 * Elements that belong to the development server, not to the app.
 *
 * `#error-toast` is injected by @expo/log-box, which only loads when the
 * bundle is served with dev=true. It is an empty absolutely-positioned div
 * that Chrome will focus, and it accounted for every remaining focus-ring
 * failure in this audit — on /contacts, /milestones and /tags-segments.
 * Counting it would report a defect that cannot exist in a production build.
 *
 * This is the only exclusion in the audit, and it is not a route exception:
 * nothing in `app/` renders it. Verified with
 * `grep -rn error-toast app components lib` (no matches) and
 * `grep -rl error-toast node_modules` (@expo/log-box).
 */
const DEV_TOOLING = '#error-toast, #logbox-root, [data-expo-devtools]';

const READ_FOCUS = `
  ${HELPERS}
  const el = document.activeElement;
  if (!el || el === document.body) return { none: true };
  if (el.matches(${JSON.stringify(DEV_TOOLING)}) || el.closest(${JSON.stringify(DEV_TOOLING)})) return { devTooling: true };
  const cs = getComputedStyle(el);
  const r = el.getBoundingClientRect();
  const ground = groundOf(el.parentElement || el);
  const hasOutline = cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0;
  const hasShadow = cs.boxShadow && cs.boxShadow !== 'none';
  return {
    tag: el.tagName.toLowerCase(), role: el.getAttribute('role') || '',
    name: nameOf(el), rawName: (el.textContent||'').slice(0,30),
    w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.left), y: Math.round(r.top),
    focusVisible: (() => { try { return el.matches(':focus-visible'); } catch { return null; } })(),
    ring: hasOutline || hasShadow,
    ringColor: cs.outlineColor, ringWidth: cs.outlineWidth, ringOffset: cs.outlineOffset,
    ringContrast: hasOutline ? ratio(cs.outlineColor, ground) : null,
    ground,
    disabled: el.getAttribute('aria-disabled') === 'true' || el.disabled === true,
  };
`;

const SURVEY = `
  ${HELPERS}
  const sel = '[tabindex="0"], button, a[href], input, select, textarea, [role="button"], [role="link"], [role="switch"], [role="checkbox"], [role="tab"]';
  const all = [...document.querySelectorAll(sel)].filter(visible);
  const leaves = all.filter(el => !all.some(o => o !== el && el.contains(o)));
  const small = [], unnamed = [], glyphOnly = [];
  const boxes = leaves.map(el => el.getBoundingClientRect());

  /* WCAG 2.5.8 in full, not just the 24x24 half of it.
     An undersized target still passes if a 24px-diameter circle centred on it
     does not overlap the circle of any other target — the spacing exception.
     A row of switches sitting alone at the end of their rows passes on
     spacing; a cluster of small controls does not. Grading without this
     reports failures the standard does not have. */
  const spacedFrom = (i) => {
    const a = boxes[i];
    const ac = { x: a.left + a.width / 2, y: a.top + a.height / 2 };
    for (let j = 0; j < boxes.length; j++) {
      if (j === i) continue;
      const b = boxes[j];
      const bc = { x: b.left + b.width / 2, y: b.top + b.height / 2 };
      const d = Math.hypot(ac.x - bc.x, ac.y - bc.y);
      if (d < 24) return false;      // the two 24px circles overlap
    }
    return true;
  };

  leaves.forEach((el, i) => {
    const r = boxes[i];
    const w = Math.round(r.width), h = Math.round(r.height);
    const name = nameOf(el);
    const raw = (el.textContent || '').trim();
    if (w < ${AA_MIN} || h < ${AA_MIN})
      small.push({ w, h, name: name.slice(0,40), role: el.getAttribute('role')||el.tagName.toLowerCase(),
                   spaced: spacedFrom(i) });
    if (!name) {
      (raw ? glyphOnly : unnamed).push({ w, h, role: el.getAttribute('role')||el.tagName.toLowerCase(),
        raw: [...raw].map(c => 'U+' + c.codePointAt(0).toString(16).toUpperCase()).slice(0,3).join(' ') });
    }
  });
  const headings = [...document.querySelectorAll('[role="heading"], h1, h2, h3, h4')].filter(visible)
    .map(e => ({ level: e.getAttribute('aria-level') || e.tagName, text: (e.textContent||'').trim().slice(0,40) }));
  const live = [...document.querySelectorAll('[aria-live], [role="alert"], [role="status"]')].length;
  const dialogs = [...document.querySelectorAll('[role="dialog"], [aria-modal="true"]')].length;
  const inputs = [...document.querySelectorAll('input, textarea, select')].filter(visible);
  const unlabelledInputs = inputs.filter(i => !nameOf(i) && !i.labels?.length).length;
  return { interactive: leaves.length, small, unnamed, glyphOnly, headings, live, dialogs,
           inputs: inputs.length, unlabelledInputs };
`;

const out = [];
for (const route of routes) {
  /* One route that hangs must not lose the other 108. A timed-out route is
     recorded as such and the run continues — a dropped route would silently
     shrink the denominator every number here is measured against. */
  try {
    await auditRoute(route);
  } catch (first) {
    try {
      try { await page.close(); } catch {}
      page = await newPage();
      await auditRoute(route);
      console.log(' '.repeat(26), '(that route needed a fresh tab)');
    } catch (second) {
      out.push({ route, error: String(second.message).slice(0, 120) });
      console.log(route.padEnd(26), 'FAILED TWICE —', String(second.message).slice(0, 50));
    }
  }
}

async function auditRoute(route) {
  await page.goto(APP + route, 4200);
  const survey = await page.evaluate(SURVEY);

  // Reset focus to the top of the document, then walk it with real Tab keys.
  await page.evaluate(`if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); return 1;`);
  const stops = []; const seen = new Set(); let trap = null;
  for (let i = 0; i < 80; i++) {
    await tab();
    const s = await page.evaluate(READ_FOCUS);
    if (s.none) break;
    if (s.devTooling) continue;   // see DEV_TOOLING above
    const key = `${s.tag}|${s.name}|${s.x},${s.y}`;
    if (seen.has(key) && stops.length > 3) break;
    seen.add(key); stops.push(s);
    if (stops.length > 6 && new Set(stops.slice(-5).map(z => z.x + ',' + z.y)).size === 1) {
      trap = s.name || s.tag; break;
    }
  }

  /* A ring must not appear from a mouse press alone — and this has to be
     measured on a page that has seen no keyboard input, because Chrome keeps
     matching :focus-visible for a while after the last key. Reloading the
     route resets that modality state; clicking straight after the Tab walk
     reports a ring that a real mouse user would never see. */
  let mouseRing = null;
  if (stops.length) {
    const t = stops[0];
    await page.goto(APP + route, 3200);
    for (const type of ['mousePressed', 'mouseReleased'])
      await page.send('Input.dispatchMouseEvent', { type, x: t.x + Math.min(10, t.w/2), y: t.y + Math.min(10, t.h/2), button: 'left', clickCount: 1 });
    await sleep(250);
    const after = await page.evaluate(READ_FOCUS);
    const extra = await page.evaluate(`
      const el = document.activeElement;
      return { path: location.pathname,
               isTextField: !!el && (el.tagName === 'TEXTAREA' ||
                 (el.tagName === 'INPUT' && !['checkbox','radio','button','submit','range'].includes(el.type))) };
    `);
    /* A text field is *supposed* to show the ring on a mouse click — a person
       typing needs to see where the characters will go, and the CSS spec makes
       :focus-visible always match there. And a control that navigates lands
       focus somewhere else entirely, which is not this control's ring. Neither
       is a defect, so neither counts. */
    mouseRing = after.none || after.devTooling || extra.isTextField || extra.path !== route
      ? false
      : Boolean(after.ring && after.focusVisible);
  }

  const noRing = stops.filter(s => !s.ring);
  const weakRing = stops.filter(s => s.ring && s.ringContrast !== null && s.ringContrast < RING_MIN);
  const unnamedStops = stops.filter(s => !s.name && !s.disabled);

  out.push({ route, ...survey, tabStops: stops.length, noRing: noRing.length,
             weakRing: weakRing.length, unnamedStops: unnamedStops.length, trap, mouseRing,
             worstRingContrast: stops.length ? Math.min(...stops.filter(s=>s.ringContrast!=null).map(s=>s.ringContrast).concat([99])) : null,
             noRingSample: noRing.slice(0,3), weakRingSample: weakRing.slice(0,3), unnamedSample: unnamedStops.slice(0,4) });

  console.log(route.padEnd(26),
    String(survey.interactive).padStart(3) + ' ctrl',
    String(stops.length).padStart(3) + ' tab',
    String(noRing.length).padStart(2) + ' noRing',
    String(weakRing.length).padStart(2) + ' weakRing',
    String(survey.glyphOnly.length + survey.unnamed.length).padStart(2) + ' unnamed',
    String(survey.small.length).padStart(3) + ' small',
    String(survey.headings.length).padStart(2) + ' hd',
    trap ? 'TRAP' : '', mouseRing ? 'MOUSE-RING' : '');
}

writeFileSync(new URL('./certify.json', import.meta.url), JSON.stringify(out, null, 2));
console.log('\nwrote certify.json');
await page.close();
