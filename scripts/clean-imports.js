/**
 * Clean up unused notReady imports after the main replacement script ran.
 */
const fs = require('fs');
const path = require('path');

const APP_DIR = path.join(__dirname, '..', 'app');

// Files that still import notReady but don't use the function call anymore
const filesToClean = [
  'subscription.tsx',
  'privacy-settings.tsx',
  'invoice-detail.tsx',
  'tax-center.tsx',
  'rate-card.tsx',
  'contracts.tsx',
  'invoices.tsx',
];

let cleaned = 0;

for (const filename of filesToClean) {
  const filePath = path.join(APP_DIR, filename);
  if (!fs.existsSync(filePath)) continue;

  let content = fs.readFileSync(filePath, 'utf-8');

  // Only clean if there are no remaining notReady() function calls
  if (/notReady\s*\(/.test(content)) {
    console.log(`⏭️  ${filename}: still has notReady() calls, skipping`);
    continue;
  }

  const before = content;

  // Remove notReady from various import patterns
  // Pattern: import { notReady } from '@/lib/actions';
  content = content.replace(/import\s*\{\s*notReady\s*\}\s*from\s*'@\/lib\/actions';\s*\n?/g, '');
  
  // Pattern: import { something, notReady } from '@/lib/actions';
  content = content.replace(/,\s*notReady\b/g, '');
  
  // Pattern: import { notReady, something } from '@/lib/actions';
  content = content.replace(/notReady\s*,\s*/g, '');
  
  // If import becomes empty, remove it
  content = content.replace(/import\s*\{\s*\}\s*from\s*'@\/lib\/actions';\s*\n?/g, '');

  if (content !== before) {
    fs.writeFileSync(filePath, content);
    cleaned++;
    console.log(`✅ ${filename}: cleaned import`);
  } else {
    console.log(`⏭️  ${filename}: no changes needed`);
  }
}

console.log(`\n🧹 Cleaned ${cleaned} files.`);
