import { defineConfig } from 'tsup'

export default defineConfig({
  entry: { index: 'src/index.ts', 'tools/index': 'src/tools/index.ts', 'oauth/index': 'src/oauth/index.ts' },
  format: ['esm', 'cjs'],
  dts: true,
  clean: true,
  sourcemap: true,
  splitting: false,
  treeshake: true,
  minify: false,
  target: 'es2022',
})
