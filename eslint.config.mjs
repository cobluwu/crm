import tseslint from 'typescript-eslint';
import eslintConfigPrettier from 'eslint-config-prettier';

export default tseslint.config(
  ...tseslint.configs.recommended,
  eslintConfigPrettier,
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      '**/.turbo/**',
      '**/coverage/**',
      'apps/web/src/vite-env.d.ts',
    ],
  },
  {
    files: ['apps/api/src/**/*.ts'],
    ignores: ['apps/api/src/prisma/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@prisma/client',
              importNames: ['PrismaClient'],
              message:
                'Do not import PrismaClient directly. Use PrismaService and withWorkspace/withUser helpers.',
            },
          ],
        },
      ],
    },
  },
);
