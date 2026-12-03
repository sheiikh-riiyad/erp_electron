const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const path = require('node:path');
const { createDatabase } = require('./database');
const { registerIpcHandlers } = require('./ipc');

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
    if (url !== 'http://localhost:3000/' && !url.startsWith('http://localhost:3000/')) {
      event.preventDefault();
    }
  });
  mainWindow.loadURL('http://localhost:3000/login');

  // Open the DevTools.
  // mainWindow.webContents.openDevTools();
};

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(() => {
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
