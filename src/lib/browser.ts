import { useEffect, useState } from 'react';

export function readStorage<T>(key: string, fallback: T): T {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? 'null') ?? fallback) as T;
  } catch {
    return fallback;
  }
}

export function useMedia(query: string) {
  const [matches, setMatches] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const media = matchMedia(query);
    const refresh = () => setMatches(media.matches);
    media.addEventListener('change', refresh);
    refresh();
    return () => media.removeEventListener('change', refresh);
  }, [query]);
  return matches;
}
