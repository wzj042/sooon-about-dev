// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { QuestionItem } from '../domain/types'

interface MockQuestionStatEntry {
  mastered?: boolean
  seenCount?: number
  answeredCount?: number
  wrongCount?: number
  totalResponseMs?: number
}

const mockPoolRef: { current: QuestionItem[] } = { current: [] }
const mockStatsRef: { current: Record<string, MockQuestionStatEntry> } = { current: {} }

vi.mock('../services/avatarService', () => ({
  generateRandomAvatar: vi.fn(async () => ({ svg: '<svg></svg>' })),
}))

vi.mock('../services/questionBank', () => ({
  loadQuestionBank: vi.fn(async () => mockPoolRef.current),
  shuffle: vi.fn((items: QuestionItem[]) => items),
  buildRoundQuestion: vi.fn((question: QuestionItem) => ({
    question: question.question,
    options: question.options,
    correctAnswer: question.answer,
  })),
}))

vi.mock('../services/questionStats', () => ({
  loadQuestionStatsMap: vi.fn(() => mockStatsRef.current),
  getQuestionStat: vi.fn((question: string, map: Record<string, MockQuestionStatEntry>) => map[question] ?? null),
  averageResponseMs: vi.fn((entry: MockQuestionStatEntry | null) => {
    if (!entry || !entry.answeredCount || entry.answeredCount <= 0) return 0
    return (entry.totalResponseMs ?? 0) / entry.answeredCount
  }),
  recordQuestionAttempt: vi.fn(() => undefined),
  isCommonSenseType: vi.fn((type?: string) => {
    const normalized = typeof type === 'string' ? type.trim().toLowerCase() : ''
    return normalized.length > 0 && normalized !== '素问' && normalized !== 'sooon_ai' && normalized !== 'ethics' && normalized !== '伦理'
  }),
  isEthicsType: vi.fn((type?: string) => {
    const normalized = typeof type === 'string' ? type.trim().toLowerCase() : ''
    return normalized === 'sooon_ai' || normalized === '素问' || normalized === '伦理'
  }),
}))

function createQuestion(id: string, type?: string): QuestionItem {
  return {
    question: `q-${id}`,
    options: [`A-${id}`, `B-${id}`, `C-${id}`, `D-${id}`],
    answer: 0,
    type,
  }
}

async function loadStore() {
  const mod = await import('./gameStore')
  return mod.useGameStore
}

describe('gameStore battle scenarios', () => {
  beforeEach(async () => {
    vi.resetModules()
    vi.clearAllMocks()
    mockPoolRef.current = []
    mockStatsRef.current = {}
    const useGameStore = await loadStore()
    useGameStore.getState().reset()
  })

  it('navigates queue questions with cursor and does not double count in session', async () => {
    const useGameStore = await loadStore()
    const queue = [createQuestion('1'), createQuestion('2'), createQuestion('3'), createQuestion('4'), createQuestion('5'), createQuestion('6')]

    useGameStore.getState().setPracticeQueue(queue)
    await useGameStore.getState().startNewGame()
    expect(useGameStore.getState().currentQuestion).toBe('q-1')
    expect(useGameStore.getState().practiceQueueCursor).toBe(0)
    expect(useGameStore.getState().totalRounds).toBe(1)
    expect(useGameStore.getState().animations.rankText).toMatchObject({ text: '第 1 / 6 题' })
    expect(useGameStore.getState().currentMaxTime).toBe(150)

    useGameStore.getState().activateQuestion()
    useGameStore.getState().selectAnswer(0)
    expect(useGameStore.getState().gamePhase).toBe('result')
    expect(useGameStore.getState().practiceQueuePracticed).toBe(1)

    // 答题后通过 nextRound 进入下一道新题
    await useGameStore.getState().nextRound()
    expect(useGameStore.getState().currentQuestion).toBe('q-2')
    expect(useGameStore.getState().practiceQueueCursor).toBe(1)
    expect(useGameStore.getState().animations.rankText).toMatchObject({ text: '第 2 / 6 题' })

    await useGameStore.getState().previousPracticeQueueQuestion()
    expect(useGameStore.getState().currentQuestion).toBe('q-1')
    expect(useGameStore.getState().practiceQueueCursor).toBe(0)

    // 手动"下一题"按钮不能切入未练习的新题
    useGameStore.getState().nextPracticeQueueQuestion()
    expect(useGameStore.getState().currentQuestion).toBe('q-1')

    // 重做已练习的题不应重复计分
    useGameStore.getState().activateQuestion()
    useGameStore.getState().selectAnswer(0)
    expect(useGameStore.getState().practiceQueuePracticed).toBe(1)
  })

  it('resets queue practice to the first question after ending and restarting', async () => {
    const useGameStore = await loadStore()
    const queue = [createQuestion('1'), createQuestion('2'), createQuestion('3')]

    useGameStore.getState().setPracticeQueue(queue)
    await useGameStore.getState().startNewGame()

    // 快速跳过到最后一题
    useGameStore.getState().activateQuestion()
    useGameStore.getState().selectAnswer(0)
    await useGameStore.getState().nextRound()

    useGameStore.getState().activateQuestion()
    useGameStore.getState().selectAnswer(0)
    await useGameStore.getState().nextRound()

    expect(useGameStore.getState().currentQuestion).toBe('q-3')
    expect(useGameStore.getState().practiceQueueCursor).toBe(2)
    expect(useGameStore.getState().practiceQueuePracticed).toBe(2)

    // 做完最后一题后进入下一题触发结束
    useGameStore.getState().activateQuestion()
    useGameStore.getState().selectAnswer(0)
    expect(useGameStore.getState().practiceQueuePracticed).toBe(3)
    await useGameStore.getState().nextRound()
    expect(useGameStore.getState().gamePhase).toBe('ended')

    // 再挑战应回到第一题并重置本会话进度
    await useGameStore.getState().startNewGame()
    expect(useGameStore.getState().currentQuestion).toBe('q-1')
    expect(useGameStore.getState().practiceQueueCursor).toBe(0)
    expect(useGameStore.getState().practiceQueuePracticed).toBe(0)
  })

  it('resets queue cursor and practiced count when setting a new queue', async () => {
    const useGameStore = await loadStore()
    const firstQueue = [createQuestion('1'), createQuestion('2')]
    useGameStore.getState().setPracticeQueue(firstQueue, 2, 1)
    expect(useGameStore.getState().practiceQueueCursor).toBe(1)
    expect(useGameStore.getState().practiceQueuePracticed).toBe(2)

    const secondQueue = [createQuestion('3'), createQuestion('4')]
    useGameStore.getState().setPracticeQueue(secondQueue)
    expect(useGameStore.getState().practiceQueueCursor).toBe(0)
    expect(useGameStore.getState().practiceQueuePracticed).toBe(0)
  })

  it('does not enter placeholder round when strict strategy has no matching questions', async () => {
    const useGameStore = await loadStore()
    mockPoolRef.current = [createQuestion('suwen-a', '素问'), createQuestion('suwen-b', '素问')]

    useGameStore.getState().updateQuestionSelectionStrategy('common_sense_only')
    await useGameStore.getState().startNewGame()

    expect(useGameStore.getState().questionLoadError).toContain('当前答题策略下没有可用题目')
    expect(useGameStore.getState().gamePhase).toBe('ready')
    expect(useGameStore.getState().currentQuestion).toBeNull()
  })

  it('keeps mastered questions in queue practice instead of filtering them out', async () => {
    const useGameStore = await loadStore()
    const queue = [createQuestion('qa'), createQuestion('qb'), createQuestion('qc'), createQuestion('qd'), createQuestion('qe')]
    mockStatsRef.current = {
      'q-qa': { mastered: true },
      'q-qb': { mastered: true },
      'q-qc': { mastered: true },
      'q-qd': { mastered: true },
      'q-qe': { mastered: true },
    }

    useGameStore.getState().setPracticeQueue(queue)
    await useGameStore.getState().startNewGame()

    expect(useGameStore.getState().currentQuestion).toBe('q-qa')
    expect(useGameStore.getState().totalRounds).toBe(1)
    expect(useGameStore.getState().questionLoadError).toBeNull()
  })

  it('does not fall back to unrelated questions for mastered_only strategy', async () => {
    const useGameStore = await loadStore()
    mockPoolRef.current = [createQuestion('a'), createQuestion('b')]
    mockStatsRef.current = {
      'q-a': { mastered: false },
      'q-b': { mastered: false },
    }

    useGameStore.getState().updateQuestionSelectionStrategy('mastered_only')
    await useGameStore.getState().startNewGame()

    expect(useGameStore.getState().questionLoadError).toContain('当前答题策略下没有可用题目')
    expect(useGameStore.getState().gamePhase).toBe('ready')
    expect(useGameStore.getState().currentQuestion).toBeNull()
  })

  it('limits unmastered_only strategy to non-mastered questions', async () => {
    const useGameStore = await loadStore()
    mockPoolRef.current = [createQuestion('a'), createQuestion('b'), createQuestion('c')]
    mockStatsRef.current = {
      'q-a': { mastered: true },
      'q-b': { mastered: false },
      'q-c': { mastered: true },
    }

    useGameStore.getState().updateQuestionSelectionStrategy('unmastered_only')
    await useGameStore.getState().startNewGame()

    expect(useGameStore.getState().currentQuestion).toBe('q-b')
    expect(useGameStore.getState().totalRounds).toBe(1)
    expect(useGameStore.getState().questionLoadError).toBeNull()
  })

  it('limits common_sense_only strategy to the selected subtype', async () => {
    const useGameStore = await loadStore()
    mockPoolRef.current = [createQuestion('chemistry-a', '化学'), createQuestion('physics-a', '物理'), createQuestion('base', '常识'), createQuestion('suwen', '素问')]

    useGameStore.getState().updateQuestionSelectionStrategy('common_sense_only')
    useGameStore.getState().updateQuestionSelectionCommonSenseType('化学')
    await useGameStore.getState().startNewGame()

    expect(useGameStore.getState().currentQuestion).toBe('q-chemistry-a')
    expect(useGameStore.getState().totalRounds).toBe(1)
    expect(useGameStore.getState().questionLoadError).toBeNull()
  })

  it('holds on the current practice question until manual advance is requested after a wrong answer', async () => {
    vi.useFakeTimers()
    try {
      const useGameStore = await loadStore()
      const queue = [createQuestion('qa'), createQuestion('qb')]

      useGameStore.getState().updatePracticeQueueFlowSettings({ autoNextDelayMs: 1000, manualNextOnWrong: true })
      useGameStore.getState().setPracticeQueue(queue)
      await useGameStore.getState().startNewGame()
      useGameStore.getState().activateQuestion()

      useGameStore.getState().selectAnswer(1)

      expect(useGameStore.getState().gamePhase).toBe('question')
      expect(useGameStore.getState().currentQuestion).toBe('q-qa')
      expect(useGameStore.getState().playerCorrect).toBe(false)

      await vi.advanceTimersByTimeAsync(1500)

      expect(useGameStore.getState().gamePhase).toBe('question')
      expect(useGameStore.getState().currentQuestion).toBe('q-qa')
      expect(useGameStore.getState().currentRound).toBe(1)

      useGameStore.getState().continuePracticeQueueAfterReview()
      expect(useGameStore.getState().gamePhase).toBe('result')

      await vi.advanceTimersByTimeAsync(139)
      expect(useGameStore.getState().currentQuestion).toBe('q-qa')

      await vi.advanceTimersByTimeAsync(1)
      expect(useGameStore.getState().currentQuestion).toBe('q-qb')
      expect(useGameStore.getState().currentRound).toBe(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('advances queue practice question after the configured auto-next delay', async () => {
    vi.useFakeTimers()
    try {
      const useGameStore = await loadStore()
      const queue = [createQuestion('qa'), createQuestion('qb')]

      useGameStore.getState().updatePracticeQueueFlowSettings({ autoNextDelayMs: 1200, manualNextOnWrong: false })
      useGameStore.getState().setPracticeQueue(queue)
      await useGameStore.getState().startNewGame()
      useGameStore.getState().activateQuestion()

      useGameStore.getState().selectAnswer(0)

      expect(useGameStore.getState().gamePhase).toBe('result')
      expect(useGameStore.getState().currentQuestion).toBe('q-qa')

      await vi.advanceTimersByTimeAsync(1199)
      expect(useGameStore.getState().currentQuestion).toBe('q-qa')
      expect(useGameStore.getState().currentRound).toBe(1)

      await vi.advanceTimersByTimeAsync(1)
      expect(useGameStore.getState().currentQuestion).toBe('q-qb')
      expect(useGameStore.getState().currentRound).toBe(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps default rounds in per_round_random mode even when candidate pool is small', async () => {
    const useGameStore = await loadStore()
    mockPoolRef.current = [createQuestion('solo')]

    useGameStore.getState().updateQuestionRandomMode('per_round_random')
    await useGameStore.getState().startNewGame()

    expect(useGameStore.getState().currentQuestion).toBe('q-solo')
    expect(useGameStore.getState().totalRounds).toBe(5)
  })

  it('keeps last-round double time when available questions shrink total rounds', async () => {
    const useGameStore = await loadStore()
    mockPoolRef.current = [createQuestion('single')]

    await useGameStore.getState().startNewGame()

    expect(useGameStore.getState().totalRounds).toBe(1)
    expect(useGameStore.getState().currentMaxTime).toBe(300)
    expect(useGameStore.getState().timeLeft).toBe(300)
  })

  it('records a wrong queue answer immediately, excluding review time and duplicate clicks', async () => {
    vi.useFakeTimers()
    const useGameStore = await loadStore()
    const { recordQuestionAttempt } = await import('../services/questionStats')
    try {
      useGameStore.getState().setPracticeQueue([createQuestion('first'), createQuestion('second')])
      useGameStore.getState().updatePracticeQueueFlowSettings({ manualNextOnWrong: true })
      await useGameStore.getState().startNewGame()
      await vi.advanceTimersByTimeAsync(500)
      useGameStore.getState().activateQuestion()
      await vi.advanceTimersByTimeAsync(2345)
      useGameStore.getState().selectAnswer(1)

      expect(recordQuestionAttempt).toHaveBeenCalledExactlyOnceWith({
        question: 'q-first', answered: true, correct: false, responseMs: 2345,
      })
      expect(useGameStore.getState().practiceQueuePracticed).toBe(1)
      expect(useGameStore.getState().gamePhase).toBe('question')
      await vi.advanceTimersByTimeAsync(6000)
      useGameStore.getState().selectAnswer(0)
      useGameStore.getState().continuePracticeQueueAfterReview()
      expect(recordQuestionAttempt).toHaveBeenCalledTimes(1)

      await vi.advanceTimersByTimeAsync(140)
      useGameStore.getState().activateQuestion()
      await vi.advanceTimersByTimeAsync(1000)
      useGameStore.getState().selectAnswer(0)
      expect(recordQuestionAttempt).toHaveBeenCalledTimes(2)
      expect(recordQuestionAttempt).toHaveBeenLastCalledWith({
        question: 'q-second', answered: true, correct: true, responseMs: 1000,
      })
    } finally {
      useGameStore.getState().destroy()
      vi.useRealTimers()
    }
  })

  it('records actual final-round response time without doubling it or waiting for the opponent', async () => {
    vi.useFakeTimers()
    const useGameStore = await loadStore()
    const { recordQuestionAttempt } = await import('../services/questionStats')
    try {
      mockPoolRef.current = [createQuestion('final')]
      await useGameStore.getState().startNewGame()
      await vi.advanceTimersByTimeAsync(1000)
      useGameStore.getState().activateQuestion()
      await vi.advanceTimersByTimeAsync(800)
      useGameStore.getState().selectAnswer(0)
      expect(recordQuestionAttempt).toHaveBeenCalledExactlyOnceWith({
        question: 'q-final', answered: true, correct: true, responseMs: 800,
      })
      await vi.advanceTimersByTimeAsync(5000)
      expect(recordQuestionAttempt).toHaveBeenCalledTimes(1)
    } finally {
      useGameStore.getState().destroy()
      vi.useRealTimers()
    }
  })
})
