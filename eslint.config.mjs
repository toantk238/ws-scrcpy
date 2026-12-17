// ESLint flat config (ESLint 9+); replaces .eslintrc and .eslintignore.
import tsPlugin from '@typescript-eslint/eslint-plugin';
import prettierRecommended from 'eslint-plugin-prettier/recommended';

export default [
    {
        ignores: ['src/public/**/*.js', 'vendor/**/*.js', 'vendor/**/*.ts', 'src/app/Util.ts', '**/*.js', 'typings/**/*.d.ts'],
    },
    ...tsPlugin.configs['flat/recommended'],
    // Formatting is Prettier's job: its plugin reports differences and turns off clashing style rules.
    prettierRecommended,
    {
        files: ['**/*.ts'],
        languageOptions: { ecmaVersion: 2020, sourceType: 'module' },
        rules: {
            // Warnings, as in typescript-eslint 5's recommended set this code was written against.
            '@typescript-eslint/no-explicit-any': 'warn',
            '@typescript-eslint/no-unused-vars': 'warn',
        },
    },
];
