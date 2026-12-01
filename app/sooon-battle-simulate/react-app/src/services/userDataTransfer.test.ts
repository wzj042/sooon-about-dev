// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { exportUserData, importUserData } from './userDataTransfer'

class FakeBlob {
  parts: string[]

  constructor(parts: unknown[]) {
    this.parts = parts.map((part) => String(part))
  }
}

function isFakeBlob(value: unknown): value is FakeBlob {
  return value instanceof FakeBlob
}

function importFile(items: unknown[]): File {
  return {
    text: async () => JSON.stringify({ version: 1, app: 'sooon-battle-simulate', items }),
  } as File
}

describe('userDataTransfer', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
    vi.stubGlobal('Blob', FakeBlob as unknown as typeof Blob)
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: () => 'blob:test',
    })
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: () => undefined,
    })
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
  })

  it('exports only battle app keys', async () => {
    localStorage.setItem('sooon-question-stats', '{"a":1}')
    localStorage.setItem('question-bank-filter-state', '{"b":1}')
    localStorage.setItem('questionSelectionStrategy', 'all_questions')
    localStorage.setItem('lastLoadedData', '[1,2,3]')

    const result = exportUserData()
    expect(result.ok).toBe(true)

    const [blob] = vi.mocked(URL.createObjectURL).mock.calls.at(-1) ?? []
    expect(isFakeBlob(blob)).toBe(true)
    if (!isFakeBlob(blob)) {
      throw new Error('Expected export blob to use FakeBlob in test environment')
    }
    const text = blob.parts.join('')
    const payload = JSON.parse(text) as { items: Array<{ key: string; value: string }> }
    const keys = payload.items.map((item) => item.key).sort()

    expect(keys).toEqual(['question-bank-filter-state', 'questionSelectionStrategy', 'sooon-question-stats'])
  })

  it('imports only battle app keys from older full exports', async () => {
    localStorage.setItem('sooon-question-stats', '{"old":1}')
    localStorage.setItem('lastLoadedData', 'stale')

    const file: Pick<File, 'text'> = {
      text: async () =>
        JSON.stringify({
          version: 1,
          app: 'sooon-battle-simulate',
          exportedAt: '2026-05-10T00:00:00.000Z',
          items: [
            { key: 'sooon-question-stats', value: '{"new":1}' },
            { key: 'lastLoadedData', value: 'huge-cache' },
            { key: 'questionSelectionStrategy', value: 'all_questions' },
          ],
        }),
    }

    const result = await importUserData(file as File)
    expect(result.ok).toBe(true)
    expect(localStorage.getItem('sooon-question-stats')).toBe('{"new":1}')
    expect(localStorage.getItem('questionSelectionStrategy')).toBe('all_questions')
    expect(localStorage.getItem('lastLoadedData')).toBe('stale')
  })

  it.each([
    [null],
    [{ key: 'sooon-question-stats', value: 42 }],
    [{ key: '', value: 'invalid' }],
    [{ key: 'sooon-question-stats', value: 'first' }, { key: 'sooon-question-stats', value: 'second' }],
  ])('rejects malformed items without changing existing data: %j', async (...items) => {
    localStorage.setItem('sooon-question-stats', 'original')

    const result = await importUserData(importFile(items))

    expect(result).toEqual({ ok: false, message: '文件格式不正确' })
    expect(localStorage.getItem('sooon-question-stats')).toBe('original')
  })

  it('replaces omitted app keys on a successful import, keeping unrelated data', async () => {
    localStorage.setItem('sooon-question-stats', 'old')
    localStorage.setItem('aiAccuracy', '80')
    localStorage.setItem('unrelated', 'keep')

    const result = await importUserData(importFile([{ key: 'sooon-question-stats', value: 'new' }]))

    expect(result.ok).toBe(true)
    expect(localStorage.getItem('sooon-question-stats')).toBe('new')
    expect(localStorage.getItem('aiAccuracy')).toBeNull()
    expect(localStorage.getItem('unrelated')).toBe('keep')
  })

  it('restores overwritten and deleted values and removes new keys when a later write exceeds quota', async () => {
    localStorage.setItem('sooon-question-stats', 'original')
    localStorage.setItem('aiAccuracy', '80')
    localStorage.setItem('unrelated', 'keep')
    const setItem = Storage.prototype.setItem
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (value === 'too large') throw new DOMException('Quota exceeded', 'QuotaExceededError')
      return setItem.call(this, key, value)
    })

    const result = await importUserData(importFile([
      { key: 'sooon-question-stats', value: 'replacement' },
      { key: 'sooon-new', value: 'new' },
      { key: 'sooon-failing', value: 'too large' },
    ]))

    expect(result.ok).toBe(false)
    expect(result.message).toContain('已保留原有数据')
    expect(localStorage.getItem('sooon-question-stats')).toBe('original')
    expect(localStorage.getItem('aiAccuracy')).toBe('80')
    expect(localStorage.getItem('sooon-new')).toBeNull()
    expect(localStorage.getItem('sooon-failing')).toBeNull()
    expect(localStorage.getItem('unrelated')).toBe('keep')
    expect(URL.createObjectURL).not.toHaveBeenCalled()
  })

  it.each([false, true])('reports failed rollback, including when recovery download fails: %s', async (downloadFails) => {
    localStorage.setItem('sooon-question-stats', 'original')
    localStorage.setItem('aiAccuracy', '80')
    const setItem = Storage.prototype.setItem
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (value === 'too large' || value === 'original') throw new DOMException('Storage unavailable', 'QuotaExceededError')
      return setItem.call(this, key, value)
    })
    if (downloadFails) vi.mocked(URL.createObjectURL).mockImplementation(() => { throw new Error('Download unavailable') })

    const result = await importUserData(importFile([
      { key: 'sooon-question-stats', value: 'replacement' },
      { key: 'sooon-failing', value: 'too large' },
    ]))

    expect(result.ok).toBe(false)
    expect(result.message).toContain('未能完整恢复')
    expect(localStorage.getItem('aiAccuracy')).toBe('80')
    if (downloadFails) {
      expect(result.message).toContain('恢复备份也无法下载')
      return
    }
    expect(result.message).toContain('已尝试下载')
    const [blob] = vi.mocked(URL.createObjectURL).mock.calls.at(-1) ?? []
    if (!isFakeBlob(blob)) throw new Error('Expected recovery backup')
    expect(JSON.parse(blob.parts.join('')).items).toEqual([
      { key: 'aiAccuracy', value: '80' },
      { key: 'sooon-question-stats', value: 'original' },
    ])
  })
})
