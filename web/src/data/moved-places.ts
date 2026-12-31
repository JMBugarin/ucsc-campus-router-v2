export const MOVED: Partial<Record<string, string>> = {
  'stevenson-library': 'stevenson-college-library',
  'core-west-w1169131635': 'lot-112',
  'east-remote-overflow-parking-lot-r10372889': 'lot-104',
  'east-remote-parking-lot-r10268417': 'lot-104',
  'hahn-student-services-parking-r12540499': 'lot-101',
  'lot-111-w66444009': 'lot-111b',
  'lot-120-w191037623': 'lot-120b',
  'lot-139-w189765352': 'lot-139a',
  'north-perimeter-w37092494': 'lot-150b',
  'performing-arts-parking-r12145111': 'lot-126',
  'west-remote-parking-lot-r12145112': 'lot-127',
}

/** The id a place has now, for links shared before it changed. */
export const currentId = (id: string): string => (Object.hasOwn(MOVED, id) ? MOVED[id] : undefined) ?? /^(lot-\d{3})-[wr]\d+$/.exec(id)?.[1] ?? id
