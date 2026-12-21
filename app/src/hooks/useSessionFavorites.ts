import { useEffect, useRef, useState } from 'react';
import { LS_SIDEBAR_FAVORITES, loadSidebarFavorites } from '../lib/sidebarNavigation';
import { invoke, listen } from '../platform/runtime';
import { electronBridge } from '../platform/electronBridge';

type Favorites = { ids: string[]; revision: number };

export function useSessionFavorites() {
  const [favorites, setFavorites] = useState(loadSidebarFavorites);
  const version = useRef(-1);
  function apply(value: Favorites) {
    if (!value || value.revision <= version.current) return;
    version.current = value.revision;
    setFavorites(new Set(value.ids));
    try { localStorage.setItem(LS_SIDEBAR_FAVORITES, JSON.stringify(value.ids)); } catch { /* Host owns the list. */ }
  }
  useEffect(() => {
    if (!electronBridge()) {
      const sync = (event: StorageEvent) => {
        if (!event.key || event.key === LS_SIDEBAR_FAVORITES) setFavorites(loadSidebarFavorites());
      };
      window.addEventListener('storage', sync);
      return () => window.removeEventListener('storage', sync);
    }
    let active = true;
    const stop = listen<Favorites>('session:favorites', event => { if (active) apply(event.payload); });
    void stop.then(async () => {
      if (!active) return;
      const value = await invoke<Favorites>('session_favorites_init', { ids: [...loadSidebarFavorites()] });
      if (active) apply(value);
    }).catch(error => console.warn('Favorites unavailable', error));
    return () => { active = false; void stop.then(fn => fn()).catch(() => {}); };
  }, []);
  function toggleFavorite(id: string) {
    if (electronBridge()) {
      void invoke<Favorites>('session_favorite_set', { id, favorite: !favorites.has(id) })
        .then(apply).catch(error => console.warn('Could not save favorite', error));
      return;
    }
    const next = new Set(favorites);
    if (!next.delete(id)) next.add(id);
    setFavorites(next);
    try { localStorage.setItem(LS_SIDEBAR_FAVORITES, JSON.stringify([...next])); } catch { /* Keep in memory. */ }
  }
  return { favorites, toggleFavorite };
}
