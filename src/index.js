const { app, BrowserWindow, dialog, ipcMain, protocol } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { createDatabase } = require('./database');
const { registerIpcHandlers } = require('./ipc');

protocol.registerSchemesAsPrivileged([
  { scheme: 'erp', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);

let database;
let removeIpcHandlers;

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
if (require('electron-squirrel-startup')) {
  app.quit();
}

const createWindow = () => {
  // Create the browser window.
  const mainWindow = new BrowserWindow({
    width: 800,
    height: 600,
    icon: path.join(__dirname, '..', 'erp.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const isBundledFrontendUrl = url.startsWith('erp://app/');

    if (!isBundledFrontendUrl) event.preventDefault();
  });

  mainWindow.loadURL('erp://app/');

  // Open the DevTools.
  // mainWindow.webContents.openDevTools();
};

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(() => {
  const frontendDirectory = path.resolve(app.getAppPath(), 'src', 'frontend');
  protocol.handle('erp', async (request) => {
    try {
      const requestUrl = new URL(request.url);
      if (requestUrl.hostname !== 'app') return new Response('Not found', { status: 404 });

      const requestPath = decodeURIComponent(requestUrl.pathname);
      const targetPath = path.resolve(frontendDirectory, `.${requestPath}`);
      if (targetPath !== frontendDirectory && !targetPath.startsWith(`${frontendDirectory}${path.sep}`)) {
        return new Response('Not found', { status: 404 });
      }

      const candidates = [targetPath, path.join(targetPath, 'index.html')];
      if (!path.extname(targetPath)) candidates.push(`${targetPath}.html`);

      // Next's static export uses relative ./_next URLs. On nested routes those
      // resolve below the route directory, while the export stores assets at
      // the frontend root, so also check the root asset folder.
      const nextAssetPath = requestPath.match(/\/_next\/(.+)$/)?.[1];
      if (nextAssetPath) {
        candidates.push(path.join(frontendDirectory, '_next', nextAssetPath));
      }

      // Next writes exported page payloads into nested __next.<route> folders,
      // although the browser requests them as one flat .txt filename.
      const pagePayload = path.basename(requestPath).match(/^__next\.(.+)\.__PAGE__\.txt$/);
      if (pagePayload) {
        const routeSegments = pagePayload[1].split('.');
        const firstRouteSegment = routeSegments.shift();
        candidates.push(path.join(
          path.dirname(targetPath),
          `__next.${firstRouteSegment}`,
          ...routeSegments,
          '__PAGE__.txt',
        ));
      }

      for (const candidate of candidates) {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          const extension = path.extname(candidate).toLowerCase();
          const contentType = {
            '.css': 'text/css; charset=utf-8',
            '.html': 'text/html; charset=utf-8',
            '.ico': 'image/x-icon',
            '.js': 'text/javascript; charset=utf-8',
            '.json': 'application/json; charset=utf-8',
            '.svg': 'image/svg+xml',
            '.txt': 'text/plain; charset=utf-8',
            '.woff2': 'font/woff2',
          }[extension] || 'application/octet-stream';
          return new Response(await fs.promises.readFile(candidate), {
            headers: { 'Content-Type': contentType },
          });
        }
      }
      console.warn(`[frontend] Missing exported file: ${requestPath}`);
      return new Response('Not found', { status: 404 });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });

  const databasePath = path.join(app.getPath('userData'), 'erp.sqlite');
  database = createDatabase(databasePath);
  removeIpcHandlers = registerIpcHandlers(ipcMain, database);
  createWindow();

  // On OS X it's common to re-create a window in the app when the
  // dock icon is clicked and there are no other windows open.
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
}).catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  dialog.showErrorBox('Unable to start ERP database', message);
  app.quit();
});

app.on('before-quit', () => {
  if (removeIpcHandlers) removeIpcHandlers();
  if (database) database.close();
});

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and import them here.
