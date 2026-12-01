interface UserDataExportItem {
  key: string
  value: string
}

interface UserDataExportPayload {
  version: 1
  app: 'sooon-battle-simulate'
  exportedAt: string
  items: UserDataExportItem[]
}

export interface UserDataTransferResult {
  ok: boolean
  message: string
}

const EXPORTED_FILE_PREFIX = 'sooon-user-data'

const ALLOWED_KEY_PREFIXES = ['sooon-', 'question-bank-'] as const
const ALLOWED_EXACT_KEYS = new Set([
  'aiSpeedMin',
  'aiSpeedMax',
  'aiAccuracy',
  'avatarFixed',
  'autoSkipEndScreen',
  'playerId',
  'opponentId',
  'optionWrapChars',
  'titleSpacingPx',
  'titleWrapChars',
  'questionSelectionStrategy',
  'questionSelectionCommonSenseType',
  'questionRandomMode',
  'autoMasterTimeLeft',
  'autoUnmasterOverSeconds',
  'settingsVersion',
  'hasSeenFeatureTip',
])

function isAppUserDataKey(key: string): boolean {
  return ALLOWED_EXACT_KEYS.has(key) || ALLOWED_KEY_PREFIXES.some((prefix) => key.startsWith(prefix))
}

function isReservedKey(key: string): boolean {
  return !isAppUserDataKey(key)
}

function listUserDataItems(): UserDataExportItem[] {
  const items: UserDataExportItem[] = []

  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index)
    if (!key || isReservedKey(key)) continue

    const value = localStorage.getItem(key)
    if (value === null) continue

    items.push({ key, value })
  }

  items.sort((left, right) => left.key.localeCompare(right.key))
  return items
}

function buildExportPayload(): UserDataExportPayload {
  return {
    version: 1,
    app: 'sooon-battle-simulate',
    exportedAt: new Date().toISOString(),
    items: listUserDataItems(),
  }
}

function makeExportFileName(): string {
  const stamp = new Date().toISOString().replaceAll('-', '').replaceAll(':', '').replace(/\.\d{3}Z$/, 'Z')
  return `${EXPORTED_FILE_PREFIX}-${stamp}.json`
}

function triggerDownload(text: string, fileName: string): void {
  const blob = new Blob([text], { type: 'application/json;charset=utf-8' })
  const objectUrl = URL.createObjectURL(blob)

  const link = document.createElement('a')
  link.href = objectUrl
  link.download = fileName
  link.click()

  URL.revokeObjectURL(objectUrl)
}

function parseImportPayload(raw: unknown): UserDataExportPayload | null {
  if (!raw || typeof raw !== 'object') return null
  const payload = raw as Partial<UserDataExportPayload>

  if (payload.version !== 1 || payload.app !== 'sooon-battle-simulate') return null
  if (!Array.isArray(payload.items)) return null

  const items: UserDataExportItem[] = []
  const seenKeys = new Set<string>()
  for (const item of payload.items) {
    if (!item || typeof item !== 'object') return null
    const typed = item as Partial<UserDataExportItem>
    if (typeof typed.key !== 'string' || typed.key.length === 0 || typeof typed.value !== 'string') return null
    if (seenKeys.has(typed.key)) return null
    seenKeys.add(typed.key)
    if (isReservedKey(typed.key)) continue
    items.push({ key: typed.key, value: typed.value })
  }

  return {
    version: 1,
    app: 'sooon-battle-simulate',
    exportedAt: typeof payload.exportedAt === 'string' ? payload.exportedAt : '',
    items,
  }
}

function applyImportedItems(items: UserDataExportItem[]): void {
  const backup = buildExportPayload()
  const originalValues = new Map(backup.items.map((item) => [item.key, item.value]))
  const importedKeys = new Set(items.map((item) => item.key))
  const changedKeys = new Set<string>()

  try {
    for (const { key } of backup.items) {
      if (!importedKeys.has(key)) {
        localStorage.removeItem(key)
        changedKeys.add(key)
      }
    }

    for (const item of items) {
      if (originalValues.get(item.key) === item.value) continue
      localStorage.setItem(item.key, item.value)
      changedKeys.add(item.key)
    }
  } catch {
    let restored = true
    // Release imported values before restoring the snapshot so quota can be reclaimed.
    for (const key of changedKeys) {
      try {
        localStorage.removeItem(key)
      } catch {
        restored = false
      }
    }
    for (const key of changedKeys) {
      const value = originalValues.get(key)
      if (value === undefined) continue
      try {
        localStorage.setItem(key, value)
      } catch {
        restored = false
      }
    }
    if (restored) throw new Error('导入失败，已保留原有数据。请检查浏览器存储空间后重试。')

    try {
      triggerDownload(JSON.stringify(backup), `recovery-${makeExportFileName()}`)
    } catch {
      throw new Error('导入失败，原数据未能完整恢复，恢复备份也无法下载。请勿继续修改数据。')
    }
    throw new Error('导入失败，原数据未能完整恢复。已尝试下载导入前的恢复备份，请确认保存后再操作。')
  }
}

export function exportUserData(): UserDataTransferResult {
  try {
    const payload = buildExportPayload()
    triggerDownload(JSON.stringify(payload), makeExportFileName())
    return {
      ok: true,
      message: `导出成功，共 ${payload.items.length} 项`,
    }
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : '导出失败',
    }
  }
}

export async function importUserData(file: File): Promise<UserDataTransferResult> {
  try {
    const text = await file.text()
    const payload = parseImportPayload(JSON.parse(text) as unknown)
    if (!payload) {
      return {
        ok: false,
        message: '文件格式不正确',
      }
    }

    applyImportedItems(payload.items)
    return {
      ok: true,
      message: `导入成功，共 ${payload.items.length} 项`,
    }
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : '导入失败',
    }
  }
}
