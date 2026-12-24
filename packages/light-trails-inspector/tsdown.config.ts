import { defineConfig } from 'tsdown'

export default defineConfig({
    entry: { 'light-trails-inspector.esm': 'src/index.ts' },
    format: 'esm',
    platform: 'browser',
    target: 'es2020',
    dts: true,
})
