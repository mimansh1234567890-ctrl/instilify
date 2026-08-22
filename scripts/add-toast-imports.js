/**
 * Add missing showToast imports to all files that use it.
 */
const fs = require('fs');
const path = require('path');

const APP_DIR = path.join(__dirname, '..', 'app');
const files = fs.readdirSync(APP_DIR).filter(f => f.endsWith('.tsx'));

let fixed = 0;

for (const filename of files) {
  const filePath = path.join(APP_DIR, filename);
  let content = fs.readFileSync(filePath, 'utf-8');

  // Skip if no showToast usage
  if (!content.includes('showToast(')) continue;

  // Skip if already imported
  if (content.includes("import { showToast }") || content.includes("import {showToast}") || 
      content.includes("showToast } from") || content.includes("showToast} from")) continue;

  // Add the import after the last import statement
  const importRegex = /^import .+$/gm;
  let lastImportMatch;
  let match;
  while ((match = importRegex.exec(content)) !== null) {
    // Handle multi-line imports: find the closing line
    if (match[0].includes('{') && !match[0].includes('}')) {
      // Multi-line import — find the closing }
      const closingIdx = content.indexOf(';', match.index);
      if (closingIdx !== -1) {
        lastImportMatch = { index: match.index, end: closingIdx + 1 };
      }
    } else {
      const lineEnd = content.indexOf('\n', match.index);
      lastImportMatch = { index: match.index, end: lineEnd !== -1 ? lineEnd + 1 : match.index + match[0].length };
    }
  }

  if (lastImportMatch) {
    const insertAt = lastImportMatch.end;
    const importLine = "import { showToast } from '@/components/Toast';\n";
    content = content.slice(0, insertAt) + importLine + content.slice(insertAt);
    fs.writeFileSync(filePath, content);
    fixed++;
    console.log(`✅ ${filename}: added showToast import`);
  } else {
    console.log(`⚠️  ${filename}: no import block found, skipping`);
  }
}

console.log(`\n📦 Added showToast import to ${fixed} files.`);
