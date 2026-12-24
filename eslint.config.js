import js from '@eslint/js'
import prettier from 'eslint-config-prettier'
import jest from 'eslint-plugin-jest'
import { defineConfig, globalIgnores } from 'eslint/config'
import globals from 'globals'
import tseslint from 'typescript-eslint'

export default defineConfig([
    globalIgnores(['**/dist', '**/coverage']),
    js.configs.recommended,
    tseslint.configs.recommended,
    prettier,
    {
        languageOptions: { globals: globals.browser },
        rules: {
            'no-console': 'error',
            'no-useless-rename': 'error',
            'object-shorthand': ['error', 'always'],
            '@typescript-eslint/no-explicit-any': 'warn',
        },
    },
    { files: ['**/*.test.ts'], ...jest.configs['flat/recommended'] },
])
