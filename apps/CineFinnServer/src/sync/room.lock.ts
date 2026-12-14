/**
 * Serializes room mutations in this process. The DB wrapper has no
 * transaction API, so this prevents the legacy lost-update race for joins,
 * leaves and promotions. Multi-process deployments would need a row lock.
 */
const roomLocks = new Map<string, Promise<void>>();

export async function withRoomLock<T>(code: string, fn: () => Promise<T>): Promise<T> {
    const previous = roomLocks.get(code) ?? Promise.resolve();

    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
        release = resolve;
    });
    const queued = previous.then(() => gate);
    roomLocks.set(code, queued);

    await previous;
    try {
        return await fn();
    } finally {
        release();
        if (roomLocks.get(code) === queued) {
            roomLocks.delete(code);
        }
    }
}
