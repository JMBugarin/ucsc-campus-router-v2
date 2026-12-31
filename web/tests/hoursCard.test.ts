import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { read } from '../public/data/hours.json'
import { HoursCard } from '../src/features/HoursCard'

afterEach(() => void vi.useRealTimers())

it('shows a week, source and menu for a supported place only', () => {
  const render = (id: string) => renderToStaticMarkup(createElement(HoursCard, { id }))
  const card = render('university-center-cafe')
  expect(card).toContain('Hours from UCSC Dining')
  expect(card).toContain('Menu</a>')
  expect(card).toContain('<summary>Today')
  expect(card).toContain('Sunday')
  expect(render('unknown')).toBe('')
  expect(render('cafe-iveta-n395037306')).toContain('href="https://order.toasttab.com/online/iveta-campus')
  expect(render('banana-joe-s-n497392843')).toContain('href="https://nutrition.sa.ucsc.edu/"')
  expect(render('slug-stop')).not.toContain('Menu</a>')
})

it('links the status itself when the hours are not known', () => {
  const link = /<a [^>]*href="https:\/\/dining\.ucsc\.edu\/locations-hours\/oakes-cafe\/"[^>]*>Check hours<\/a>/
  const card = (id = 'oakes-caf-n2187585342') => renderToStaticMarkup(createElement(HoursCard, { id }))
  vi.useFakeTimers({ now: new Date('2030-01-01T20:00Z') })
  expect(card()).toMatch(link)
  vi.setSystemTime(new Date(read + 'T20:00Z'))
  expect(card('slug-stop')).toContain('<strong>Temporarily closed</strong>')
})
