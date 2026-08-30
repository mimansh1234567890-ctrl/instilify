/** Every route the app can reach, printed one per line. */
import { readdirSync } from 'fs';

const walk = (dir, prefix = '') =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.isDirectory()) {
      if (e.name === '__tests__') return [];
      // (tabs) is a route group: it adds nothing to the URL.
      return walk(`${dir}/${e.name}`, e.name.startsWith('(') ? prefix : `${prefix}/${e.name}`);
    }
    if (!e.name.endsWith('.tsx')) return [];
    const stem = e.name.replace(/\.tsx$/, '');
    if (stem === '_layout' || stem.startsWith('+') || stem.includes('[')) return [];
    return [stem === 'index' ? `${prefix}/` : `${prefix}/${stem}`];
  });

const routes = [...new Set(walk('app').map((r) => r.replace(/\/\//g, '/')))].sort();
console.log(routes.join('\n'));
