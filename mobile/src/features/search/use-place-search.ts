import { useEffect, useState } from 'react';

import { useServices } from '@/app-services';
import type { Place } from './place';

type Results = { kind: 'loading' | 'error' | 'empty' } | { kind: 'ready'; places: Place[] };

export function usePlaceSearch(initial = '') {
  const { search } = useServices();
  const [text, setText] = useState(initial);
  const [query, setQuery] = useState(initial.trim());
  const [reply, setReply] = useState<{ query: string; attempt: number; results: Results }>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), 300);
    return () => clearTimeout(timer);
  }, [text]);
  useEffect(() => {
    if (query === '') return;
    let active = true;
    const finish = (results: Results) => active && setReply({ query, attempt, results });
    search.search(query).then(
      (places) => finish({ kind: 'ready', places }),
      () => finish({ kind: 'error' }),
    );
    return () => { active = false; };
  }, [search, query, attempt]);
  const results: Results = !query ? { kind: 'empty' }
    : reply?.query === query && reply.attempt === attempt ? reply.results : { kind: 'loading' };
  return { text, setText, query, results, retry: () => setAttempt((n) => n + 1) };
}
