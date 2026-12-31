import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { HoursCard } from '../src/features/HoursCard'

it('shows a week, source and menu for a supported place only', () => {
  const render = (id: string) => renderToStaticMarkup(createElement(HoursCard, { id }))
  const card = render('university-center-cafe')
  expect(card).toContain('Hours from UCSC Dining')
  expect(card).toContain('Menu</a>')
  expect(card).toContain('<summary>Today')
  expect(card).toContain('Sunday')
  expect(render('unknown')).toBe('')
})
