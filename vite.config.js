import { defineConfig } from 'vite';
import { gitHandler } from './tools/git-handler.mjs';

// The git helper (GET /api/git?url=…) rides along in the dev and preview servers.
const gitHelper = {
  name: 'lanternwork-git',
  configureServer(server) {
    server.middlewares.use(gitHandler());
  },
  configurePreviewServer(server) {
    server.middlewares.use(gitHandler());
  },
};

// One copy of three.js whether it is reached as `three` or through `three/addons/...`.
export default defineConfig({
  plugins: [gitHelper],
  resolve: { dedupe: ['three'] },
  optimizeDeps: { exclude: ['three'] },
});
