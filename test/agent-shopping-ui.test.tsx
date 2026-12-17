import { describe, expect, mock, test } from 'bun:test'

import { fireEvent, render, screen } from '@testing-library/react'
import type { UIMessage } from 'ai'

import { scrollFollowDecision } from '#/features/agent/scroll-follow'
import { formatShoppingAnswers, ShoppingQuestion } from '#/features/agent/ShoppingQuestion'
import { parseAskQuestionInput } from '#/lib/agent/shopping'
import { questionLimitReached } from '#/server/agent/shopping.server'

const batched = {
  questions: [
    { question: 'Budget?', multiple: false, options: ['Up to €20k', 'Up to €40k'] },
    { question: 'Must-haves?', multiple: true, options: ['4x4', 'Automatic', '7 seats'] },
    { question: 'Fuel?', multiple: false, options: ['Diesel', 'Petrol'] },
  ],
}

function ask(id: string): UIMessage {
  return {
    id,
    role: 'assistant',
    parts: [
      {
        type: 'tool-ask_question',
        toolCallId: id,
        state: 'output-available',
        input: batched,
        output: { status: 'awaiting_answer' },
      },
    ] as UIMessage['parts'],
  }
}

function user(id: string, text: string): UIMessage {
  return { id, role: 'user', parts: [{ type: 'text', text }] }
}

describe('scrollFollowDecision', () => {
  test('releases on an upward scroll and re-sticks only at the bottom', () => {
    const client = 500
    // A small upward drag near the bottom still releases.
    expect(
      scrollFollowDecision({ top: 900, height: 1400 }, { top: 890, height: 1400, client }),
    ).toBe('release')
    expect(
      scrollFollowDecision({ top: 900, height: 1400 }, { top: 860, height: 1400, client }),
    ).toBe('release')
    // Content shrinking clamps scrollTop down; that is not the reader leaving.
    expect(
      scrollFollowDecision({ top: 900, height: 1400 }, { top: 700, height: 1200, client }),
    ).toBe('stick')
    expect(
      scrollFollowDecision({ top: 400, height: 1400 }, { top: 600, height: 1400, client }),
    ).toBe('keep')
    expect(
      scrollFollowDecision({ top: 600, height: 1400 }, { top: 890, height: 1400, client }),
    ).toBe('stick')
  })
})

describe('batched ask_question', () => {
  test('parses batched and legacy single-question inputs', () => {
    expect(parseAskQuestionInput(batched)).toHaveLength(3)
    expect(
      parseAskQuestionInput({ question: 'Budget?', multiple: false, options: ['A', 'B'] }),
    ).toHaveLength(1)
    expect(parseAskQuestionInput({ questions: JSON.stringify(batched.questions) })).toHaveLength(3)
    const tooMany = { questions: [...batched.questions, ...batched.questions] }
    expect(parseAskQuestionInput(tooMany)).toHaveLength(4)
    expect(parseAskQuestionInput({ questions: [] })).toBeNull()
  })

  test('steps through every question and sends one combined answer', () => {
    const answer = mock(async (_text: string) => {})
    render(<ShoppingQuestion input={batched} locale="en" answer={answer} disabled={false} />)
    expect(screen.getByText('1/3')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Up to €40k' }))
    expect(screen.getByText('Must-haves?')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '4x4' }))
    fireEvent.click(screen.getByRole('button', { name: '7 seats' }))
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
    expect(answer).toHaveBeenCalledTimes(1)
    expect(answer.mock.calls[0]?.[0]).toBe(
      'Budget? — Up to €40k\nMust-haves? — 4x4, 7 seats\nFuel? — Skip',
    )
  })

  test('show results now sends answers so far plus the marker', () => {
    const questions = parseAskQuestionInput(batched) ?? []
    expect(formatShoppingAnswers(questions, [['Up to €20k']], 'en', true)).toBe(
      'Budget? — Up to €20k\nShow results now',
    )
  })

  test('limits guided shopping to two question rounds and honours show results now', () => {
    expect(questionLimitReached([user('u1', 'family car'), ask('a1'), user('u2', 'x')])).toBe(false)
    expect(questionLimitReached([ask('a1'), user('u2', 'x'), ask('a2'), user('u3', 'y')])).toBe(
      true,
    )
    expect(questionLimitReached([ask('a1'), user('u2', 'Budget?: A\nShow results now')])).toBe(true)
  })
})
