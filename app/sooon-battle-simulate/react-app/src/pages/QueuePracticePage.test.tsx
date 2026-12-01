// @vitest-environment jsdom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as queue from '../services/practiceQueue'
import { useGameStore } from '../store/gameStore'
import { QueuePracticePage } from './QueuePracticePage'

vi.mock('../services/practiceQueue', () => ({
  consumePracticeQueue: vi.fn(),
  loadLastPracticeQueueSession: vi.fn(),
  updateLastPracticeQueueSessionCounts: vi.fn(),
}))
vi.mock('../components/game/GameBoard', () => ({ GameBoard: () => null }))

const originalActions = {
  setPracticeQueue: useGameStore.getState().setPracticeQueue,
  startNewGame: useGameStore.getState().startNewGame,
}
const saved = { question: '已保存队列', options: ['A', 'B', 'C', 'D'], answer: 0 }
const pending = { question: '待开始队列', options: ['A', 'B', 'C', 'D'], answer: 0 }
let root: Root
let container: HTMLDivElement

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  localStorage.clear()
  useGameStore.getState().reset()
  useGameStore.setState({ setPracticeQueue: vi.fn(), startNewGame: vi.fn(async () => undefined) })
  vi.mocked(queue.loadLastPracticeQueueSession).mockResolvedValue({ questions: [saved], cursor: 0, practicedCount: 1 })
  vi.mocked(queue.consumePracticeQueue).mockResolvedValue([pending])
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  useGameStore.setState(originalActions)
  container.remove()
  window.history.replaceState(null, '', '/')
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it.each([true, false])('uses hash-router resume parameters instead of the document query (resume: %s)', async (resume) => {
  // The document query deliberately disagrees with the route query.
  window.history.replaceState(null, '', `/?resumeQueue=${resume ? '0' : '1'}#/queue-practice${resume ? '?resumeQueue=1' : ''}`)
  await act(async () => root.render(<HashRouter><QueuePracticePage /></HashRouter>))

  expect(useGameStore.getState().setPracticeQueue).toHaveBeenCalledExactlyOnceWith(
    [resume ? saved : pending], resume ? 1 : 0, 0,
  )
  expect(queue.consumePracticeQueue).toHaveBeenCalledTimes(resume ? 0 : 1)
  expect(useGameStore.getState().startNewGame).toHaveBeenCalledOnce()
})
