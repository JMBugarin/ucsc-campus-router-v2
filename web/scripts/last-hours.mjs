// Starts the refresh from the newest hours the website has, so a source that fails keeps its last good entries.
import { readFileSync, writeFileSync } from 'node:fs'
import { isSnapshot, newestHours } from '../src/data/hours.ts'

const file = new URL('../public/data/hours.json', import.meta.url)
const response = await fetch('https://jmbugarin.github.io/ucsc-campus-router-v2/data/hours.json')
if (!response.ok) throw new Error(`No published hours: ${response.status}`)
const live = await response.json()
if (!isSnapshot(live)) throw new Error('The published hours are damaged')
writeFileSync(file, JSON.stringify(newestHours(JSON.parse(readFileSync(file, 'utf8')), live)) + '\n')
