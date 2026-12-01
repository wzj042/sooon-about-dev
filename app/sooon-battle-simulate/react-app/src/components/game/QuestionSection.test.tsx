// @vitest-environment jsdom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { QuestionSection } from './QuestionSection'

it('keeps the question and answer visible during the practice review delay', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const props = {
    question: '练习题', options: ['答案 A', '答案 B', '答案 C', '答案 D'],
    playerSelection: 1, opponentSelection: null, playerCorrect: false, opponentCorrect: null,
    correctAnswer: 0, playerScore: 0, opponentScore: 0, maxScore: 900,
    practiceMode: true, optionWrapChars: 16, titleSpacingPx: 12, titleWrapChars: 0,
    onQuestionShown: vi.fn(), onSelect: vi.fn(),
  }
  try {
    await act(async () => root.render(<QuestionSection {...props} gamePhase="question" optionsExitAnimationTimestamp={null} />))
    await act(async () => root.render(<QuestionSection {...props} gamePhase="result" optionsExitAnimationTimestamp={Date.now()} />))
    await act(async () => vi.advanceTimersByTimeAsync(3000))

    expect(container.querySelector('.question-text')?.textContent).toBe('练习题')
    expect(container.querySelectorAll('.option')).toHaveLength(4)
    expect(container.querySelector('.option.correct')?.textContent).toContain('答案 A')
    expect(container.querySelector('.option.wrong')?.textContent).toContain('答案 B')
  } finally {
    await act(async () => root.unmount())
    container.remove()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }
})
