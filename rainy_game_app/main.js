const { app, BrowserWindow, Menu, session } = require('electron');
const http = require('http');
const fs = require('fs');
const path = require('path');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

let server = null;
let mainWindow = null;

function getGameRoot() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'game');
  }
  return path.resolve(__dirname, '..');
}

function startLocalServer(gameRoot) {
  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      const reqUrl = decodeURIComponent((req.url || '/').split('?')[0]);
      const rel = reqUrl === '/' ? 'rainy_convenience_store.html' : reqUrl.replace(/^\/+/, '');
      const fullPath = path.resolve(gameRoot, rel);
      const safeRoot = path.resolve(gameRoot) + path.sep;
      if (!fullPath.startsWith(safeRoot) && fullPath !== path.resolve(gameRoot)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      fs.readFile(fullPath, (err, data) => {
        if (err) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        const ext = path.extname(fullPath).toLowerCase();
        res.writeHead(200, {
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          'Cache-Control': 'no-cache'
        });
        res.end(data);
      });
    });
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      resolve(srv);
    });
  });
}

async function createWindow() {
  Menu.setApplicationMenu(null);

  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    if (permission === 'pointerLock' || permission === 'fullscreen') {
      callback(true);
      return;
    }
    callback(false);
  });

  const gameRoot = getGameRoot();
  server = await startLocalServer(gameRoot);
  const { port } = server.address();

  const iconPath = path.join(__dirname, 'build', 'icon.png');
  mainWindow = new BrowserWindow({
    width: 1366,
    height: 820,
    minWidth: 960,
    minHeight: 600,
    title: '雨夜回声 · 星夜大道潜行逃生',
    backgroundColor: '#060b16',
    autoHideMenuBar: true,
    show: false,
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  });

  const consoleErrors = [];
  mainWindow.webContents.on('console-message', (_e, level, message) => {
    if (level >= 3) consoleErrors.push(message);
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    if (process.env.SMOKE_TEST_MS) {
      setTimeout(async () => {
        try {
          const res = await mainWindow.webContents.executeJavaScript(`(() => {
            const errOv = document.getElementById('error-overlay');
            const errVisible = errOv ? getComputedStyle(errOv).display !== 'none' : false;
            const titleEl = document.getElementById('title-screen');
            const booted = !!window.__rainyGameBooted;
            document.getElementById('start-stealth-normal')?.click();
            const titleAfter = titleEl ? titleEl.classList.contains('show') : true;
            const stealthVis = document.getElementById('stealth-hud')?.classList.contains('show');
            const ammoText = document.getElementById('ammo-count')?.textContent;
            return { booted, errVisible, titleAfter, stealthVis, ammoText };
          })()`);
          console.log('ELECTRON_SMOKE_RESULT:', JSON.stringify({ ...res, consoleErrors }));
        } catch (err) {
          console.error('ELECTRON_SMOKE_ERROR:', err);
        } finally {
          app.quit();
        }
      }, Math.max(1500, Number(process.env.SMOKE_TEST_MS) || 3000));
    }
  });

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') {
      event.preventDefault();
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
    }
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  await mainWindow.loadURL(`http://127.0.0.1:${port}/rainy_convenience_store.html`);
}

app.whenReady().then(createWindow).catch((err) => {
  console.error('Failed to launch game window:', err);
  app.quit();
});

app.on('window-all-closed', () => {
  if (server) {
    try { server.close(); } catch (_) {}
    server = null;
  }
  app.quit();
});
