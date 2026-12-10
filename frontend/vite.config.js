import {defineConfig} from 'vite';
import {existsSync} from 'node:fs';
import {resolve} from 'node:path';

const site = resolve(existsSync('../site/index.html') ? '../site' : '../dist');
export default defineConfig({
  build:{
    outDir:site,emptyOutDir:false,cssCodeSplit:false,
    rollupOptions:{
      input:resolve('src/main.tsx'),
      output:{entryFileNames:'portal-router.js',assetFileNames:'portal-[name][extname]'}
    }
  }
});
