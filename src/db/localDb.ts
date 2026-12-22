import { STANDALONE } from '../config';
import type {
  AppNotification,
  Assessment,
  ClassRoom,
  Commitment,
  DidacticUnit,
  HolidayExclusion,
  LessonSlot,
  SyncEntityBase,
  SyncEntityType,
  SyncOutboxItem,
} from '../types/domain';

const DB_NAME = 'cattedra_offline_db';
const DB_VERSION = 2;

export const STORE_NAMES: SyncEntityType[] = [
  'classes',
  'units',
  'lessons',
  'assessments',
  'holidays',
  'commitments',
];

type AllStoreName =
  | SyncEntityType
  | 'notifications'
  | 'syncOutbox'
  | 'meta';

let dbPromise: Promise<IDBDatabase> | null = null;

/** Database alternativo (in memoria) se il browser blocca IndexedDB. */
let idbFactoryOverride: IDBFactory | null = null;
export function useFallbackIndexedDb(factory: IDBFactory) {
  idbFactoryOverride = factory;
  dbPromise = null;
}

export function openLocalDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = (idbFactoryOverride ?? indexedDB).open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;

      if (!db.objectStoreNames.contains('classes')) {
        const s = db.createObjectStore('classes', { keyPath: 'id' });
        s.createIndex('updatedAt', 'updatedAt');
      }
      if (!db.objectStoreNames.contains('units')) {
        const s = db.createObjectStore('units', { keyPath: 'id' });
        s.createIndex('classId', 'classId');
        s.createIndex('updatedAt', 'updatedAt');
      }
      if (!db.objectStoreNames.contains('lessons')) {
        const s = db.createObjectStore('lessons', { keyPath: 'id' });
        s.createIndex('classId', 'classId');
        s.createIndex('date', 'date');
        s.createIndex('updatedAt', 'updatedAt');
      }
      if (!db.objectStoreNames.contains('assessments')) {
        const s = db.createObjectStore('assessments', { keyPath: 'id' });
        s.createIndex('classId', 'classId');
        s.createIndex('scheduledDate', 'scheduledDate');
        s.createIndex('updatedAt', 'updatedAt');
      }
      if (!db.objectStoreNames.contains('holidays')) {
        const s = db.createObjectStore('holidays', { keyPath: 'id' });
        s.createIndex('classId', 'classId');
        s.createIndex('updatedAt', 'updatedAt');
      }
      if (!db.objectStoreNames.contains('commitments')) {
        const s = db.createObjectStore('commitments', { keyPath: 'id' });
        s.createIndex('date', 'date');
        s.createIndex('updatedAt', 'updatedAt');
      }
      if (!db.objectStoreNames.contains('notifications')) {
        const s = db.createObjectStore('notifications', { keyPath: 'id' });
        s.createIndex('createdAt', 'createdAt');
      }
      if (!db.objectStoreNames.contains('syncOutbox')) {
        const s = db.createObjectStore('syncOutbox', { keyPath: 'id' });
        s.createIndex('createdAt', 'createdAt');
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

async function getAllFromStore<T>(storeName: AllStoreName): Promise<T[]> {
  const db = await openLocalDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result as T[]);
    req.onerror = () => reject(req.error);
  });
}

async function putManyInStore<T>(storeName: AllStoreName, items: T[]): Promise<void> {
  if (items.length === 0) return;
  const db = await openLocalDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    for (const item of items) {
      store.put(item);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function deleteFromStore(storeName: AllStoreName, id: string): Promise<void> {
  const db = await openLocalDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getMeta<T = unknown>(key: string): Promise<T | null> {
  const db = await openLocalDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('meta', 'readonly');
    const req = tx.objectStore('meta').get(key);
    req.onsuccess = () => resolve(req.result ? (req.result.value as T) : null);
    req.onerror = () => reject(req.error);
  });
}

export async function setMeta<T = unknown>(key: string, value: T): Promise<void> {
  const db = await openLocalDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('meta', 'readwrite');
    tx.objectStore('meta').put({ key, value });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadAllLocalData() {
  const [classes, units, lessons, assessments, holidays, commitments, notifications, outbox] =
    await Promise.all([
      getAllFromStore<ClassRoom>('classes'),
      getAllFromStore<DidacticUnit>('units'),
      getAllFromStore<LessonSlot>('lessons'),
      getAllFromStore<Assessment>('assessments'),
      getAllFromStore<HolidayExclusion>('holidays'),
      getAllFromStore<Commitment>('commitments'),
      getAllFromStore<AppNotification>('notifications'),
      getAllFromStore<SyncOutboxItem>('syncOutbox'),
    ]);

  return {
    classes: classes.filter((c) => !c.deleted),
    units: units.filter((u) => !u.deleted),
    lessons: lessons.filter((l) => !l.deleted),
    assessments: assessments.filter((a) => !a.deleted),
    holidays: holidays.filter((h) => !h.deleted),
    commitments: commitments.filter((c) => !c.deleted),
    notifications: notifications.sort((a, b) => b.createdAt - a.createdAt),
    outbox: outbox.sort((a, b) => a.createdAt - b.createdAt),
  };
}

export async function getRawStoreRecords(
  storeName: SyncEntityType,
): Promise<SyncEntityBase[]> {
  return getAllFromStore<SyncEntityBase>(storeName);
}

export async function upsertEntitiesAndQueueSync<T extends SyncEntityBase>(
  entityType: SyncEntityType,
  entities: T[],
  skipOutbox = false,
): Promise<void> {
  if (entities.length === 0) return;
  await putManyInStore(entityType, entities);
  if (!skipOutbox && !STANDALONE) {
    const now = Date.now();
    const outboxItems: SyncOutboxItem[] = entities.map((item) => ({
      id: `${entityType}:${item.id}:${now}:${Math.random().toString(36).slice(2, 7)}`,
      entityType,
      entityId: item.id,
      operation: item.deleted ? 'delete' : 'upsert',
      payload: item,
      createdAt: now,
      attempts: 0,
    }));
    await putManyInStore('syncOutbox', outboxItems);
  }
}

export async function saveNotifications(items: AppNotification[]): Promise<void> {
  await putManyInStore('notifications', items);
}

export async function markNotificationReadLocal(id: string): Promise<void> {
  const all = await getAllFromStore<AppNotification>('notifications');
  const found = all.find((n) => n.id === id);
  if (found) {
    await putManyInStore('notifications', [{ ...found, read: true }]);
  }
}

export async function markAllNotificationsReadLocal(): Promise<void> {
  const all = await getAllFromStore<AppNotification>('notifications');
  const updated = all.map((n) => (n.read ? n : { ...n, read: true }));
  await putManyInStore('notifications', updated);
}

export async function getOutboxItems(): Promise<SyncOutboxItem[]> {
  const items = await getAllFromStore<SyncOutboxItem>('syncOutbox');
  return items.sort((a, b) => a.createdAt - b.createdAt);
}

export async function removeOutboxIds(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await openLocalDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('syncOutbox', 'readwrite');
    const store = tx.objectStore('syncOutbox');
    for (const id of ids) {
      store.delete(id);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearAllStores(): Promise<void> {
  const db = await openLocalDb();
  const stores: AllStoreName[] = [
    'classes',
    'units',
    'lessons',
    'assessments',
    'holidays',
    'commitments',
    'notifications',
    'syncOutbox',
  ];
  await Promise.all(
    stores.map(
      (storeName) =>
        new Promise<void>((resolve, reject) => {
          const tx = db.transaction(storeName, 'readwrite');
          tx.objectStore(storeName).clear();
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        }),
    ),
  );
}

export async function getDbDiagnostics() {
  const [classes, units, lessons, assessments, holidays, outbox] =
    await Promise.all([
      getAllFromStore<ClassRoom>('classes'),
      getAllFromStore<DidacticUnit>('units'),
      getAllFromStore<LessonSlot>('lessons'),
      getAllFromStore<Assessment>('assessments'),
      getAllFromStore<HolidayExclusion>('holidays'),
      getAllFromStore<SyncOutboxItem>('syncOutbox'),
    ]);

  return {
    classesCount: classes.filter((c) => !c.deleted).length,
    unitsCount: units.filter((u) => !u.deleted).length,
    lessonsCount: lessons.filter((l) => !l.deleted).length,
    assessmentsCount: assessments.filter((a) => !a.deleted).length,
    holidaysCount: holidays.filter((h) => !h.deleted).length,
    pendingOutboxCount: outbox.length,
    tombstonesCount:
      classes.filter((c) => c.deleted).length +
      units.filter((u) => u.deleted).length +
      lessons.filter((l) => l.deleted).length +
      assessments.filter((a) => a.deleted).length +
      holidays.filter((h) => h.deleted).length,
  };
}
