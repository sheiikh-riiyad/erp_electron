const { app, autoUpdater, dialog } = require('electron');

const UPDATE_REPOSITORY = 'sheiikh-riiyad/erp_electron';
let updateCheckRunning = false;
let updateDownloadStarted = false;

function parseStableVersion(version) {
  const match = String(version).trim().replace(/^v/i, '').match(/^(\d+)\.(\d+)\.(\d+)(?:\+.*)?$/);
  return match ? match.slice(1).map(Number) : null;
}

function isNewerVersion(candidate, current) {
  const candidateParts = parseStableVersion(candidate);
  const currentParts = parseStableVersion(current);
  if (!candidateParts || !currentParts) return false;

  for (let index = 0; index < candidateParts.length; index += 1) {
    if (candidateParts[index] > currentParts[index]) return true;
    if (candidateParts[index] < currentParts[index]) return false;
  }
  return false;
}

async function checkForUpdateAfterLogin(mainWindow) {
  if (!app.isPackaged || !['win32', 'darwin'].includes(process.platform) || updateCheckRunning || updateDownloadStarted) return;
  updateCheckRunning = true;

  try {
    const response = await fetch(`https://api.github.com/repos/${UPDATE_REPOSITORY}/releases/latest`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'ERP-Workspace-Updater',
      },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`GitHub returned HTTP ${response.status}`);

    const release = await response.json();
    const latestVersion = typeof release.tag_name === 'string' ? release.tag_name : '';
    if (release.draft || release.prerelease || !isNewerVersion(latestVersion, app.getVersion())) return;

    const options = {
      type: 'info',
      title: 'Update available',
      message: `ERP Workspace ${latestVersion} is available.`,
      detail: 'Would you like to download and install it now? The app will restart automatically when the update is ready.',
      buttons: ['Update now', 'Later'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    };
    const { response: choice } = mainWindow && !mainWindow.isDestroyed()
      ? await dialog.showMessageBox(mainWindow, options)
      : await dialog.showMessageBox(options);

    if (choice !== 0) return;

    updateDownloadStarted = true;
    const feedUrl = `https://update.electronjs.org/${UPDATE_REPOSITORY}/${process.platform}-${process.arch}/${app.getVersion()}`;
    autoUpdater.setFeedURL({ url: feedUrl });
    autoUpdater.once('update-downloaded', () => autoUpdater.quitAndInstall());
    autoUpdater.once('update-not-available', async () => {
      updateDownloadStarted = false;
      const unavailableOptions = {
        type: 'info',
        title: 'Update not ready',
        message: 'This release is not ready for automatic installation yet.',
        detail: 'Please try again later or download the release from GitHub.',
        buttons: ['OK'],
        noLink: true,
      };
      if (mainWindow && !mainWindow.isDestroyed()) await dialog.showMessageBox(mainWindow, unavailableOptions);
    });
    autoUpdater.once('error', async (error) => {
      updateDownloadStarted = false;
      console.warn('Unable to download the ERP Workspace update:', error);
      const errorOptions = {
        type: 'error',
        title: 'Update failed',
        message: 'The update could not be downloaded.',
        detail: 'Check your internet connection and try again after signing in.',
        buttons: ['OK'],
        noLink: true,
      };
      if (mainWindow && !mainWindow.isDestroyed()) await dialog.showMessageBox(mainWindow, errorOptions);
    });
    autoUpdater.checkForUpdates().catch((error) => {
      console.warn('Unable to start the ERP Workspace update:', error);
    });
  } catch (error) {
    console.warn('Unable to check for ERP Workspace updates:', error);
  } finally {
    updateCheckRunning = false;
  }
}

module.exports = { checkForUpdateAfterLogin };
