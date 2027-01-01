import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import {
  IpcChannels,
  type AppInfo,
  type CdExportRequest,
  type CdPlaylistItem,
  type ConsoleRunRequest,
  type DepName,
  type EnqueueDownload,
  type EnqueueItem,
  type JobStatus,
  type M3uRequest,
  type PlaylistLoadOptions,
  type ReplaceRequest,
  type Settings
} from '@shared/ipc'
import { getSettings, updateSettings } from './settings/store'
import { getAllDepsStatus, installDep, updateYtdlp } from './deps'
import { cancelPlaylistLoad, loadPlaylist } from './playlist/service'
import { replaceTrack, searchVideos, unreplaceTrack } from './playlist/replace'
import * as queue from './queue/manager'
import { readArchiveIds } from './queue/files'
import { clearErrors, listErrors } from './errors'
import { killConsole, runConsole, testCookies } from './console'
import { pasteCookies, removeCookies, savedCookies } from './cookies'
import type { Site } from '@shared/sites'
import { folderInfo, writeM3u } from './library'
import { cancelExport, getCdState, resolvePlaylist, scanFolder, startExport } from './cdexport'
import { checkForUpdate, openUpdate } from './update'
import { logsDir } from './paths'
import { mkdir, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/** Registra todos os handlers de IPC (renderer → main). */
export function registerIpcHandlers(): void {
  ipcMain.handle(IpcChannels.appInfo, (): AppInfo => ({
    name: app.getName(),
    version: app.getVersion(),
    electron: process.versions.electron,
    node: process.versions.node,
    chrome: process.versions.chrome,
    platform: process.platform
  }))
  ipcMain.handle(IpcChannels.updateCheck, () => checkForUpdate())
  ipcMain.handle(IpcChannels.updateOpen, (_e, target: 'download' | 'page') =>
    openUpdate(target === 'page' ? 'page' : 'download')
  )

  ipcMain.handle(IpcChannels.settingsGet, () => getSettings())
  ipcMain.handle(IpcChannels.settingsUpdate, (_e, patch: Partial<Settings>) => updateSettings(patch))

  ipcMain.handle(IpcChannels.depsStatus, () => getAllDepsStatus())
  ipcMain.handle(IpcChannels.depsInstall, (_e, name: DepName) => installDep(name))
  ipcMain.handle(IpcChannels.depsUpdateYtdlp, () => updateYtdlp())

  ipcMain.handle(IpcChannels.dialogPickFolder, async (e, defaultPath?: string) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    const options: Electron.OpenDialogOptions = { defaultPath, properties: ['openDirectory', 'createDirectory'] }
    const res = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    return res.canceled ? null : (res.filePaths[0] ?? null)
  })
  ipcMain.handle(IpcChannels.shellShowItem, (_e, path: string) => shell.showItemInFolder(path))
  ipcMain.handle(IpcChannels.shellOpenExternal, async (_e, url: string) => {
    // só links dos sites suportados: a UI não deve conseguir abrir URLs arbitrárias
    if (/^https:\/\/(www\.|m\.|music\.)?(youtube\.com|youtu\.be|instagram\.com|facebook\.com|x\.com|twitter\.com)\//i.test(url)) await shell.openExternal(url)
  })
  ipcMain.handle(IpcChannels.shellOpenPath, async (_e, path: string) => {
    // só pastas existentes (nunca executa arquivos)
    const isDir = await stat(path).then((s) => s.isDirectory()).catch(() => false)
    if (isDir) await shell.openPath(path)
  })
  ipcMain.handle(IpcChannels.shellOpenLogs, async () => {
    await mkdir(logsDir(), { recursive: true })
    await shell.openPath(logsDir())
  })
  ipcMain.handle(
    IpcChannels.dialogSaveText,
    async (e, defaultName: string, content: string, filterName: string, extensions: string[]) => {
      const win = BrowserWindow.fromWebContents(e.sender)
      const options: Electron.SaveDialogOptions = {
        defaultPath: join(app.getPath('documents'), defaultName),
        filters: [{ name: filterName, extensions }]
      }
      const res = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
      if (res.canceled || !res.filePath) return null
      await writeFile(res.filePath, content, 'utf8')
      return res.filePath
    }
  )

  ipcMain.handle(IpcChannels.dialogPickFile, async (e, filterName: string, extensions: string[]) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    const options: Electron.OpenDialogOptions = { properties: ['openFile'], filters: [{ name: filterName, extensions }] }
    const res = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    return res.canceled ? null : (res.filePaths[0] ?? null)
  })

  ipcMain.handle(IpcChannels.consoleRun, (_e, req: ConsoleRunRequest) => runConsole(req))
  ipcMain.handle(IpcChannels.consoleKill, () => killConsole())
  ipcMain.handle(IpcChannels.cookiesTest, () => testCookies())
  ipcMain.handle(IpcChannels.cookiesSaved, () => savedCookies())
  ipcMain.handle(IpcChannels.cookiesPaste, () => pasteCookies())
  ipcMain.handle(IpcChannels.cookiesRemove, (_e, site: Site) => removeCookies(site))

  ipcMain.handle(IpcChannels.folderInfo, (_e, outputDir: string, videoIds: string[]) => folderInfo(outputDir, videoIds))
  ipcMain.handle(IpcChannels.m3uWrite, (_e, req: M3uRequest) => writeM3u(req))

  ipcMain.handle(IpcChannels.cdScanFolder, (_e, dir: string, recursive: boolean) => scanFolder(dir, recursive))
  ipcMain.handle(IpcChannels.cdResolvePlaylist, (_e, outputDir: string, items: CdPlaylistItem[]) => resolvePlaylist(outputDir, items))
  ipcMain.handle(IpcChannels.cdStart, (_e, req: CdExportRequest) => startExport(req))
  ipcMain.handle(IpcChannels.cdCancel, () => cancelExport())
  ipcMain.handle(IpcChannels.cdState, () => getCdState())

  ipcMain.handle(IpcChannels.errorsList, () => listErrors())
  ipcMain.handle(IpcChannels.errorsClear, () => clearErrors())
  ipcMain.handle(IpcChannels.queueRetryFailed, () => queue.retryFailed())
  ipcMain.handle(IpcChannels.queueReplaceJob, (_e, id: string, video: { videoId: string; url: string; title: string }) =>
    queue.replaceJob(id, video)
  )

  ipcMain.handle(IpcChannels.playlistLoad, (_e, url: string, opts?: PlaylistLoadOptions) => loadPlaylist(url, opts))
  ipcMain.handle(IpcChannels.playlistCancel, () => cancelPlaylistLoad())
  ipcMain.handle(IpcChannels.playlistSearch, (_e, query: string) => searchVideos(query))
  ipcMain.handle(IpcChannels.playlistReplace, (_e, req: ReplaceRequest) => replaceTrack(req))
  ipcMain.handle(IpcChannels.playlistUnreplace, (_e, playlistId: string, originalId: string) => unreplaceTrack(playlistId, originalId))

  ipcMain.handle(IpcChannels.queueList, () => queue.listQueue())
  ipcMain.handle(IpcChannels.queueAdd, (_e, items: EnqueueItem[]) => queue.addToQueue(items))
  ipcMain.handle(IpcChannels.queuePauseAll, () => queue.pauseAll())
  ipcMain.handle(IpcChannels.queueResumeAll, () => queue.resumeAll())
  ipcMain.handle(IpcChannels.queuePauseJob, (_e, id: string) => queue.pauseJob(id))
  ipcMain.handle(IpcChannels.queueResumeJob, (_e, id: string) => queue.resumeJob(id))
  ipcMain.handle(IpcChannels.queueRetryJob, (_e, id: string) => queue.retryJob(id))
  ipcMain.handle(IpcChannels.queueRemoveJob, (_e, id: string) => queue.removeJob(id))
  ipcMain.handle(IpcChannels.queueClear, (_e, statuses: JobStatus[]) => queue.clearByStatus(statuses))
  ipcMain.handle(IpcChannels.queueSetFormat, (_e, changes: Array<{ id: string; download: EnqueueDownload }>) => queue.setFormat(changes))
  ipcMain.handle(IpcChannels.queueSetRule, (_e, id: string, choice: string) => queue.setRule(id, choice))
  ipcMain.handle(IpcChannels.queueClearFinished, () => queue.clearFinished())
  ipcMain.handle(IpcChannels.archiveIds, (_e, outputDir: string) => readArchiveIds(outputDir))
}
