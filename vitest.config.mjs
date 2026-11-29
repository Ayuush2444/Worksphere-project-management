import {defineConfig} from 'vitest/config';
export default defineConfig({test:{include:['tests/**/*.test.{mjs,tsx}'],testTimeout:20000,reporters:['default'],coverage:{include:['apps/api/*.mjs','apps/web/app/**/*.{ts,tsx}'],reporter:['text','html','json-summary']}},oxc:{jsx:{runtime:'automatic'}}});
