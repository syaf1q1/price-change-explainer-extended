// Folder picker for the installed copy: opens the Windows folder dialog on this computer.
import { createError, defineEventHandler } from 'h3'
import { execFile } from 'node:child_process'
import { guardSetup } from '../../utils/setup'
import { setting } from '../../utils/config'

const PS = `Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description = 'Choose a folder'; $f = New-Object System.Windows.Forms.Form -Property @{TopMost = $true}; if ($d.ShowDialog($f) -eq 'OK') { [Console]::Out.Write($d.SelectedPath) }`

export default defineEventHandler(async (event) => {
  guardSetup(event, undefined, true)
  if (setting('APP_MODE') !== 'desktop' || process.platform !== 'win32') throw createError({ statusCode: 400, statusMessage: 'Type the folder path instead' })
  const path = await new Promise<string>((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-STA', '-Command', PS], { timeout: 300_000, windowsHide: true }, (err, stdout) => resolve(err ? '' : stdout.trim()))
  })
  return { path }
})
