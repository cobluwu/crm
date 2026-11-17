const { execSync } = require('child_process');

try {
  execSync('tsc -p tsconfig.cjs.json', { stdio: 'inherit' });
  execSync('tsc -p tsconfig.esm.json', { stdio: 'inherit' });
} catch (error) {
  process.exit(error.status || 1);
}
