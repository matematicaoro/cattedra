import {
  getMeta,
  getOutboxItems,
  getRawStoreRecords,
  removeOutboxIds,
  setMeta,
  STORE_NAMES,
  upsertEntitiesAndQueueSync,
} from './localDb';
import type { SyncEntityBase, SyncEntityType } from '../types/domain';
import { STANDALONE } from '../config';

export interface SyncStatusState {
  syncCode: string;
  deviceId: string;
  online: boolean;
  syncing: boolean;
  pendingChanges: number;
  lastSyncedAt: number | null;
  lastError: string | null;
  realtimeConnected: boolean;
}

const DEFAULT_SYNC_CODE = 'docente-demo-2026';

export async function getOrInitSyncIdentity(): Promise<{
  syncCode: string;
  deviceId: string;
}> {
  let syncCode = await getMeta<string>('syncCode');
  if (!syncCode) {
    syncCode = DEFAULT_SYNC_CODE;
    await setMeta('syncCode', syncCode);
  }
  let deviceId = await getMeta<string>('deviceId');
  if (!deviceId) {
    deviceId = `dev-${crypto.randomUUID().slice(0, 8)}`;
    await setMeta('deviceId', deviceId);
  }
  return { syncCode, deviceId };
}

export async function setSyncWorkspaceCode(newCode: string): Promise<string> {
  const sanitized = newCode
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]/g, '-')
    .slice(0, 48);
  const finalCode = sanitized || DEFAULT_SYNC_CODE;
  await setMeta('syncCode', finalCode);
  await setMeta('lastSyncedAt', 0);
  return finalCode;
}

function shouldAcceptRemote(
  localItem: SyncEntityBase | undefined,
  remoteItem: SyncEntityBase,
): boolean {
  if (!localItem) return true;
  if (remoteItem.version > localItem.version) return true;
  if (remoteItem.version === localItem.version && remoteItem.updatedAt > localItem.updatedAt) {
    return true;
  }
  return false;
}

export async function pushAndPullSync(syncCode: string, deviceId: string): Promise<{
  pushed: number;
  pulled: number;
  serverTimestamp: number;
}> {
  if (STANDALONE) return { pushed: 0, pulled: 0, serverTimestamp: Date.now() };
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('Dispositivo offline: modifiche salvate in coda locale');
  }

  // 1. Flush outbox mutations first
  const outbox = await getOutboxItems();
  let pushed = 0;

  if (outbox.length > 0) {
    // Deduplicate latest mutation per entityType + entityId
    const latestByEntity = new Map<string, (typeof outbox)[number]>();
    for (const item of outbox) {
      latestByEntity.set(`${item.entityType}:${item.entityId}`, item);
    }

    const mutations = Array.from(latestByEntity.values()).map((item) => ({
      entityType: item.entityType,
      entityId: item.entityId,
      operation: item.operation,
      payload: item.payload,
    }));

    const pushRes = await fetch('/api/sync/push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ syncCode, deviceId, mutations }),
      signal: AbortSignal.timeout(12000),
    });
    if (!pushRes.ok) {
      throw new Error(`Errore invio sync (${pushRes.status})`);
    }
    pushed = mutations.length;
    await removeOutboxIds(outbox.map((o) => o.id));
  }

  // 2. Pull delta since lastSyncedAt
  const lastSyncedAt = (await getMeta<number>('lastSyncedAt')) ?? 0;
  const pullRes = await fetch(
    `/api/sync/pull?syncCode=${encodeURIComponent(syncCode)}&since=${lastSyncedAt}`,
    { signal: AbortSignal.timeout(12000) },
  );
  if (!pullRes.ok) {
    throw new Error(`Errore ricezione sync (${pullRes.status})`);
  }

  const data = (await pullRes.json()) as {
    serverTimestamp: number;
    collections: Partial<Record<SyncEntityType, SyncEntityBase[]>>;
  };

  let pulled = 0;
  for (const storeName of STORE_NAMES) {
    const remoteItems = data.collections?.[storeName] ?? [];
    if (remoteItems.length === 0) continue;

    const existing = await getRawStoreRecords(storeName);
    const localMap = new Map(existing.map((e) => [e.id, e]));
    const toApply: SyncEntityBase[] = [];

    for (const remote of remoteItems) {
      const local = localMap.get(remote.id);
      if (shouldAcceptRemote(local, remote)) {
        toApply.push(remote);
      }
    }

    if (toApply.length > 0) {
      await upsertEntitiesAndQueueSync(storeName, toApply, true);
      pulled += toApply.length;
    }
  }

  await setMeta('lastSyncedAt', data.serverTimestamp);
  return { pushed, pulled, serverTimestamp: data.serverTimestamp };
}

export async function pushFullSnapshotIfServerEmpty(
  syncCode: string,
  deviceId: string,
): Promise<void> {
  if (STANDALONE) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  const pullRes = await fetch(
    `/api/sync/pull?syncCode=${encodeURIComponent(syncCode)}&since=0`,
  );
  if (!pullRes.ok) return;
  const data = (await pullRes.json()) as {
    collections: Partial<Record<SyncEntityType, SyncEntityBase[]>>;
  };

  const remoteTotal = STORE_NAMES.reduce(
    (acc, key) => acc + (data.collections?.[key]?.length ?? 0),
    0,
  );

  if (remoteTotal === 0) {
    // Seed initial local data to server so second devices immediately receive it
    const mutations: Array<{
      entityType: SyncEntityType;
      entityId: string;
      operation: 'upsert';
      payload: SyncEntityBase;
    }> = [];
    for (const storeName of STORE_NAMES) {
      const records = await getRawStoreRecords(storeName);
      for (const rec of records) {
        mutations.push({
          entityType: storeName,
          entityId: rec.id,
          operation: 'upsert',
          payload: rec,
        });
      }
    }
    if (mutations.length > 0) {
      await fetch('/api/sync/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ syncCode, deviceId, mutations }),
      });
    }
  }
}

export function subscribeRealtimeSync(
  syncCode: string,
  deviceId: string,
  onRemoteUpdate: () => void,
  onConnectionChange: (connected: boolean) => void,
): () => void {
  if (STANDALONE) {
    onConnectionChange(false);
    return () => {};
  }
  const url = `/api/sync/stream?syncCode=${encodeURIComponent(syncCode)}&deviceId=${encodeURIComponent(deviceId)}`;
  const source = new EventSource(url);

  source.onopen = () => {
    onConnectionChange(true);
  };

  source.addEventListener('sync_update', (event) => {
    try {
      const payload = JSON.parse((event as MessageEvent).data) as {
        sourceDeviceId?: string;
      };
      if (payload.sourceDeviceId !== deviceId) {
        onRemoteUpdate();
      }
    } catch {
      onRemoteUpdate();
    }
  });

  source.onerror = () => {
    onConnectionChange(false);
  };

  return () => {
    onConnectionChange(false);
    source.close();
  };
}
