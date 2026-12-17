import { readFileSync, writeFileSync } from 'node:fs'
import { build } from 'vite'

const notices = ['react', 'react-dom', 'scheduler', 'dexie', 'dexie-react-hooks', 'lucide-react']
  .map(name => name + '\n' + readFileSync('node_modules/' + name + '/LICENSE', 'utf8').trim())
  .join('\n\n').replaceAll('\r\n', '\n')

// The server and Android packaging both consume checked-in assets directly.
for (const [entry, outDir, fileName] of [
  ['server/index.ts', 'dist', 'server.js'],
  ['src/main.tsx', '../../public/training', 'client.js'],
]) {
  await build({
    configFile: false,
    publicDir: false,
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    build: {
      target: 'es2022',
      outDir,
      emptyOutDir: false,
      lib: { entry, formats: ['es'], fileName: () => fileName },
      minify: fileName === 'client.js',
      rolldownOptions: {
        output: {minify: fileName === 'client.js'},
      },
    },
  })
}

const client = '../../public/training/client.js'
writeFileSync(client, '/*!\n' + notices.trim().replace(/[ \t]+$/gm,'') + '\n*/\n' + readFileSync(client, 'utf8'))
