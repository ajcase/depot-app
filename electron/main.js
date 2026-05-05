const { app, BrowserWindow, ipcMain, dialog, shell, Tray, Menu, nativeImage } = require('electron');
const path = require('path');

let mainWindow = null;
let tray = null;
let serverPort = null;

// Start the Express server — await the port it actually bound to
const { ready } = require('../server.js');

function createWindow(port) {
  serverPort = port;

  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    titleBarStyle: 'hiddenInset',
    backgroundColor: '#0d0f12',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
    title: 'Depot',
    show: false,
  });

  mainWindow.loadURL(`http://localhost:${port}`);

  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('closed', () => { mainWindow = null; });

  // Open external links in system browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
}

function createTray(port) {
  const iconPath = path.join(__dirname, '..', 'assets', 'icon.icns');
  const icon = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 });
  tray = new Tray(icon);
  tray.setToolTip('Depot');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Depot', click: () => {
      if (mainWindow) mainWindow.focus();
      else createWindow(port);
    }},
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]));
}

app.whenReady().then(async () => {
  const port = await ready; // guaranteed: server is listening before window loads
  createWindow(port);
  createTray(port);
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (mainWindow === null && serverPort) createWindow(serverPort);
});

ipcMain.handle('pick-folder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory'],
    title: 'Select your projects folder',
    buttonLabel: 'Select Folder',
  });
  return result.canceled ? null : result.filePaths[0];
});

ipcMain.handle('open-external', (_, url) => shell.openExternal(url));
