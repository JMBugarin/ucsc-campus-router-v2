import { expect, it, vi } from 'vitest'
import { writeFileSync } from 'node:fs'

vi.mock('node:fs', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs')>()
  return {
    ...fs,
    readFileSync(path: string, encoding: 'utf8') {
      const data = fs.readFileSync(path, encoding)
      return path.endsWith('lower_campus.csv') ? data.replace(/^36\.98583,-122\.05361,.*\n/m, '') : data
    },
    writeFileSync: vi.fn(),
  }
})

it('rejects a missing lower-campus height before replacing the graph', async () => {
  const script = '../scripts/build-data.mjs'
  await expect(import(script)).rejects.toThrow('Missing graph heights (1)')
  expect(writeFileSync).not.toHaveBeenCalled()
})
