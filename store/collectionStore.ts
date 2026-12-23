import { create } from 'zustand';
import type { DavCollection } from '../types';

/** Tasks and contacts share the same shape: items of every collection, reloaded after each change. */
export interface CollectionState<Item, Fields> {
  collections: DavCollection[];
  items: Item[];
  isLoading: boolean;
  error: string | null;
  reset: () => void;
  refresh: () => Promise<void>;
  create: (collection: DavCollection, fields: Fields) => Promise<void>;
  update: (item: Item, fields: Fields) => Promise<void>;
  remove: (item: Item) => Promise<void>;
}

export interface CollectionService<Item, Fields> {
  collections: () => Promise<DavCollection[]>;
  items: (collection: DavCollection) => Promise<Item[]>;
  create: (collection: DavCollection, fields: Fields) => Promise<void>;
  update: (item: Item, fields: Fields) => Promise<void>;
  remove: (item: Item) => Promise<void>;
}

export function createCollectionStore<Item, Fields>(
  service: () => CollectionService<Item, Fields>,
  compare: (a: Item, b: Item) => number,
) {
  let generation = 0;
  return create<CollectionState<Item, Fields>>((set, get) => {
    const changed = async (operation: Promise<void>) => {
      await operation;
      await get().refresh();
    };
    return {
      collections: [],
      items: [],
      isLoading: false,
      error: null,
      reset: () => {
        generation++;
        set({ collections: [], items: [], isLoading: false, error: null });
      },
      refresh: async () => {
        const request = ++generation;
        set({ isLoading: true, error: null });
        try {
          const api = service();
          const collections = await api.collections();
          const items = (await Promise.all(collections.map(api.items))).flat().sort(compare);
          if (request === generation) set({ collections, items, isLoading: false });
        } catch (error) {
          if (request === generation) set({ isLoading: false, error: error instanceof Error ? error.message : String(error) });
        }
      },
      create: (collection, fields) => changed(service().create(collection, fields)),
      update: (item, fields) => changed(service().update(item, fields)),
      remove: (item) => changed(service().remove(item)),
    };
  });
}
