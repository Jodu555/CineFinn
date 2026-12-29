import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bytesToUnit, formatBytes } from '../src/bytes.ts';
import { debounce, throttle } from '../src/index.ts';
import { parseHttpRange } from '../src/range.ts';
import { ThrottleStream } from '../src/stream.ts';
import { msToReadable, timeAgo, wait } from '../src/time.ts';
import { tryCatch } from '../src/tryCatch.ts';

test('Bytes works with iec false', () => {
    assert.deepEqual(bytesToUnit(1, false), { value: 1, unit: 'B' })
    assert.deepEqual(bytesToUnit(555, false), { value: 555, unit: 'B' })
    assert.deepEqual(bytesToUnit(1000, false), { value: 1, unit: 'KB' })
    assert.deepEqual(bytesToUnit(1000 ** 2, false), { value: 1, unit: 'MB' })
    assert.deepEqual(bytesToUnit(1000 ** 3, false), { value: 1, unit: 'GB' })
    assert.deepEqual(bytesToUnit(1000 ** 4, false), { value: 1, unit: 'TB' })
    assert.deepEqual(bytesToUnit(1000 ** 5, false), { value: 1, unit: 'PB' })
    assert.deepEqual(bytesToUnit(1000 ** 6, false), { value: 1, unit: 'EB' })
})

test('Bytes works with formatting iec false', () => {
    assert.deepEqual(formatBytes(1, 2, false), '1.00 B')
    assert.deepEqual(formatBytes(555, 2, false), '555.00 B')

    assert.deepEqual(formatBytes(1000, 2, false), '1.00 KB')

    assert.deepEqual(formatBytes(1000 ** 2, 2, false), '1.00 MB')

    assert.deepEqual(formatBytes(6541646, 3, false), '6.542 MB')

    assert.deepEqual(formatBytes(1000 ** 3, 2, false), '1.00 GB')
    assert.deepEqual(formatBytes(1000 ** 4, 2, false), '1.00 TB')
    assert.deepEqual(formatBytes(1000 ** 5, 2, false), '1.00 PB')
    assert.deepEqual(formatBytes(1000 ** 6, 2, false), '1.00 EB')
})

test('Bytes works with iec true', () => {
    assert.deepEqual(bytesToUnit(1, true), { value: 1, unit: 'B' })
    assert.deepEqual(bytesToUnit(555, true), { value: 555, unit: 'B' })
    assert.deepEqual(bytesToUnit(1000, true), { value: 1000, unit: 'B' })
    assert.deepEqual(bytesToUnit(1023, true), { value: 1023, unit: 'B' })

    assert.deepEqual(bytesToUnit(1024, true), { value: 1, unit: 'KiB' })

    assert.deepEqual(bytesToUnit(1024 ** 2, true), { value: 1, unit: 'MiB' })
    assert.deepEqual(bytesToUnit(1024 ** 3, true), { value: 1, unit: 'GiB' })
    assert.deepEqual(bytesToUnit(1024 ** 4, true), { value: 1, unit: 'TiB' })
    assert.deepEqual(bytesToUnit(1024 ** 5, true), { value: 1, unit: 'PiB' })
    assert.deepEqual(bytesToUnit(1024 ** 6, true), { value: 1, unit: 'EiB' })
})

test('Bytes works with formatting iec true', () => {
    assert.deepEqual(formatBytes(1, 2, true), '1.00 B')
    assert.deepEqual(formatBytes(555, 2, true), '555.00 B')
    assert.deepEqual(formatBytes(1000, 2, true), '1000.00 B')
    assert.deepEqual(formatBytes(1023, 2, true), '1023.00 B')

    assert.deepEqual(formatBytes(1024, 2, true), '1.00 KiB')

    assert.deepEqual(formatBytes(1024 ** 2, 2, true), '1.00 MiB')

    assert.deepEqual(formatBytes(6541646, 3, true), '6.239 MiB')

    assert.deepEqual(formatBytes(1024 ** 3, 2, true), '1.00 GiB')
    assert.deepEqual(formatBytes(1024 ** 4, 2, true), '1.00 TiB')
    assert.deepEqual(formatBytes(1024 ** 5, 2, true), '1.00 PiB')
    assert.deepEqual(formatBytes(1024 ** 6, 2, true), '1.00 EiB')
})

test('Bytes handles defaults, fractional values, zero and the largest units', () => {
    assert.deepEqual(bytesToUnit(0), { value: 0, unit: 'B' })
    assert.deepEqual(bytesToUnit(999), { value: 999, unit: 'B' })
    assert.deepEqual(bytesToUnit(999.9), { value: 999.9, unit: 'B' })
    assert.deepEqual(bytesToUnit(-1000), { value: -1000, unit: 'B' })
    assert.deepEqual(bytesToUnit(1500, false), { value: 1.5, unit: 'KB' })
    assert.deepEqual(bytesToUnit(1536, true), { value: 1.5, unit: 'KiB' })
    assert.deepEqual(bytesToUnit(1000 ** 7, false), { value: 1, unit: 'ZB' })
    assert.deepEqual(bytesToUnit(1000 ** 8, false), { value: 1, unit: 'YB' })
    assert.deepEqual(bytesToUnit(1000 ** 9, false), { value: 1000, unit: 'YB' })
    assert.deepEqual(bytesToUnit(1024 ** 7, true), { value: 1, unit: 'ZiB' })
    assert.deepEqual(bytesToUnit(1024 ** 8, true), { value: 1, unit: 'YiB' })
    assert.deepEqual(bytesToUnit(1024 ** 9, true), { value: 1024, unit: 'YiB' })
    assert.equal(formatBytes(0), '0.00 B')
    assert.equal(formatBytes(1000), '1.00 KB')
    assert.equal(formatBytes(1536, 0, true), '2 KiB')
    assert.equal(formatBytes(1234, 1, false), '1.2 KB')
    assert.equal(formatBytes(-1, 2), '-1.00 B')
})

test('msToReadable formats durations with days, hours, minutes, seconds and milliseconds', () => {
    assert.equal(msToReadable(1), '1ms')
    assert.equal(msToReadable(10), '10ms')
    assert.equal(msToReadable(100), '100ms')
    assert.equal(msToReadable(500), '500ms')
    assert.equal(msToReadable(1000), '1s')
    assert.equal(msToReadable(1234), '1s.234ms')
    assert.equal(msToReadable(1500), '1s.500ms')
    assert.equal(msToReadable(65432), '1m 5s.432ms')
    assert.equal(msToReadable(60000), '1m')
    assert.equal(msToReadable(3600000), '1h')
    assert.equal(msToReadable(86400000), '1d')
    assert.equal(msToReadable(183845600), '2d 3h 4m 5s.600ms')
    assert.equal(msToReadable(90061001), '1d 1h 1m 1s.1ms')
})

test('msToReadable handles zero and optional seconds and milliseconds', () => {
    assert.equal(msToReadable(0), '0ms')
    assert.equal(msToReadable(0, { millis: false, seconds: true }), '0s')
    assert.equal(msToReadable(0, { millis: false, seconds: false }), '0m')
    assert.equal(msToReadable(0, { millis: true, seconds: false }), '0ms')
    assert.equal(msToReadable(65432, { millis: false, seconds: true }), '1m 5s')
    assert.equal(msToReadable(65432, { millis: false, seconds: false }), '1m')
    assert.equal(msToReadable(1234, { millis: true, seconds: false }), '234ms')
})

test('timeAgo formats relative times across all units and locales', () => {
    const now = Date.now();
    const en = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
    const de = new Intl.RelativeTimeFormat('de', { numeric: 'auto' });

    assert.equal(timeAgo(new Date(now), 'en'), en.format(0, 'second'));
    assert.equal(timeAgo(new Date(now - 5000), 'en'), en.format(-5, 'second'));
    assert.equal(timeAgo(new Date(now - 5 * 60_000 - 30_000), 'en'), en.format(-5, 'minute'));
    assert.equal(timeAgo(new Date(now - (2 * 60 + 30) * 60_000), 'en'), en.format(-2, 'hour'));
    assert.equal(timeAgo(new Date(now - (3 * 86400 + 12 * 3600) * 1000), 'en'), en.format(-3, 'day'));
    assert.equal(timeAgo(new Date(now - (5 * 30 * 86400 + 5 * 86400) * 1000), 'en'), en.format(-5, 'month'));
    assert.equal(timeAgo(new Date(now - (2 * 365 * 86400 + 30 * 86400) * 1000), 'en'), en.format(-2, 'year'));
    assert.equal(timeAgo(new Date(now - 2 * 86400_000), 'de'), de.format(-2, 'day'));
})

test('wait resolves only after the timeout elapses', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    t.after(() => t.mock.timers.reset());

    let settled = false;
    const pending = wait(50).then(() => {
        settled = true;
    });
    t.mock.timers.tick(49);
    await Promise.resolve();
    assert.equal(settled, false);
    t.mock.timers.tick(1);
    await pending;
    assert.equal(settled, true);
})

test('debounce waits for the default delay and invokes only the latest arguments', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    t.after(() => t.mock.timers.reset());

    const calls: string[] = [];
    const debounced = debounce((value: string) => calls.push(value));

    debounced('first');
    t.mock.timers.tick(999);
    assert.deepEqual(calls, []);
    debounced('second');
    t.mock.timers.tick(999);
    assert.deepEqual(calls, []);
    t.mock.timers.tick(1);
    assert.deepEqual(calls, ['second']);
    t.mock.timers.tick(1000);
    assert.deepEqual(calls, ['second']);
})

test('debounce supports a custom delay and multiple arguments', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    t.after(() => t.mock.timers.reset());

    const calls: number[][] = [];
    const debounced = debounce((...args: number[]) => calls.push(args), 25);

    debounced(1, 2);
    t.mock.timers.tick(24);
    assert.deepEqual(calls, []);
    t.mock.timers.tick(1);
    assert.deepEqual(calls, [[1, 2]]);
})

test('debounce with getKey flushes the previous key immediately and debounces the same key', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    t.after(() => t.mock.timers.reset());

    const calls: string[] = [];
    const debounced = debounce(
        (key: string, value: number) => calls.push(`${key}:${value}`),
        100,
        (key) => key,
    );

    debounced('a', 1);
    t.mock.timers.tick(50);
    debounced('a', 2);
    t.mock.timers.tick(100);
    assert.deepEqual(calls, ['a:2']);

    debounced('b', 1);
    assert.deepEqual(calls, ['a:2']);
    t.mock.timers.tick(20);
    debounced('c', 1);
    assert.deepEqual(calls, ['a:2', 'b:1']);
    t.mock.timers.tick(99);
    assert.deepEqual(calls, ['a:2', 'b:1']);
    t.mock.timers.tick(1);
    assert.deepEqual(calls, ['a:2', 'b:1', 'c:1']);
})

test('throttle runs leading calls immediately and coalesces trailing calls', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    t.after(() => t.mock.timers.reset());

    const calls: number[] = [];
    const throttled = throttle((value: number) => calls.push(value), 100);

    throttled(1);
    assert.deepEqual(calls, [1]);
    throttled(2);
    throttled(3);
    t.mock.timers.tick(99);
    assert.deepEqual(calls, [1]);
    t.mock.timers.tick(1);
    assert.deepEqual(calls, [1, 3]);

    throttled(4);
    t.mock.timers.tick(99);
    assert.deepEqual(calls, [1, 3]);
    t.mock.timers.tick(1);
    assert.deepEqual(calls, [1, 3, 4]);

    t.mock.timers.tick(100);
    throttled(5);
    assert.deepEqual(calls, [1, 3, 4, 5]);
})

test('parseHttpRange returns none for absent, empty and non-byte ranges', () => {
    for (const range of [undefined, null, '', 'items=0-9', '0-9', 'BYTES=0-9', 'bytes 0-9']) {
        assert.deepEqual(parseHttpRange(range, 100), { state: 'none' }, String(range));
    }
    assert.deepEqual(parseHttpRange(undefined, 0), { state: 'none' });
    assert.deepEqual(parseHttpRange('items=0-9', -5), { state: 'none' });
})

test('parseHttpRange rejects malformed, multi, out-of-bounds and zero-size ranges', () => {
    const invalidRanges = [
        'bytes=',
        'bytes=-',
        'bytes=  ',
        'bytes=-0',
        'bytes=-00',
        'bytes=0-1,5-9',
        'bytes=0-1,',
        'bytes=0',
        'bytes=0-1-2',
        'bytes=a-5',
        'bytes=0-5x',
        'bytes=1_0-2',
        'bytes=+1-2',
        'bytes=5-4',
        'bytes=100-100',
        'bytes=100-',
        'bytes=101-200',
        'bytes=150-100',
    ];
    for (const range of invalidRanges) {
        assert.deepEqual(parseHttpRange(range, 100), { state: 'invalid' }, range);
    }
    for (const range of ['bytes=0-0', 'bytes=-1', 'bytes=10-']) {
        assert.deepEqual(parseHttpRange(range, 0), { state: 'invalid' }, `${range} @ 0`);
        assert.deepEqual(parseHttpRange(range, -1), { state: 'invalid' }, `${range} @ -1`);
    }
})

test('parseHttpRange resolves explicit, open-ended, suffix and clamped ranges', () => {
    const cases: Array<[string, number, { state: 'applied'; start: number; end: number }]> = [
        ['bytes=0-0', 100, { state: 'applied', start: 0, end: 0 }],
        ['bytes=0-9', 100, { state: 'applied', start: 0, end: 9 }],
        ['bytes=10-', 100, { state: 'applied', start: 10, end: 99 }],
        ['bytes=0-', 100, { state: 'applied', start: 0, end: 99 }],
        ['bytes=90-200', 100, { state: 'applied', start: 90, end: 99 }],
        ['bytes=99-200', 100, { state: 'applied', start: 99, end: 99 }],
        ['bytes=0-9999', 100, { state: 'applied', start: 0, end: 99 }],
        ['bytes=99-99', 100, { state: 'applied', start: 99, end: 99 }],
        ['bytes=99-', 100, { state: 'applied', start: 99, end: 99 }],
        ['bytes=000-005', 100, { state: 'applied', start: 0, end: 5 }],
        ['bytes= 5 - 10 ', 100, { state: 'applied', start: 5, end: 10 }],
        ['bytes=-10', 100, { state: 'applied', start: 90, end: 99 }],
        ['bytes=-100', 100, { state: 'applied', start: 0, end: 99 }],
        ['bytes=-500', 100, { state: 'applied', start: 0, end: 99 }],
        ['bytes=-1', 1, { state: 'applied', start: 0, end: 0 }],
        ['bytes=-2', 1, { state: 'applied', start: 0, end: 0 }],
        ['bytes=0-0', 1, { state: 'applied', start: 0, end: 0 }],
    ];
    for (const [range, fileSize, expected] of cases) {
        assert.deepEqual(parseHttpRange(range, fileSize), expected, `${range} @ ${fileSize}`);
    }
})

test('tryCatch returns data for synchronous and asynchronous success', async () => {
    assert.deepEqual(tryCatch(() => 42), { data: 42, error: null });
    assert.deepEqual(tryCatch(() => undefined), { data: undefined, error: null });
    assert.deepEqual(await tryCatch(async () => 'ok'), { data: 'ok', error: null });
    assert.deepEqual(await tryCatch(() => Promise.resolve(123)), { data: 123, error: null });
})

test('tryCatch captures synchronous and asynchronous errors', async () => {
    const syncError = new Error('sync failure');
    const syncResult = tryCatch((): number => {
        throw syncError;
    });
    assert.equal(syncResult.data, null);
    assert.equal(syncResult.error, syncError);

    const asyncError = new Error('async failure');
    const asyncResult = await tryCatch(async () => {
        throw asyncError;
    });
    assert.equal(asyncResult.data, null);
    assert.equal(asyncResult.error, asyncError);

    const rejected = await tryCatch(() => Promise.reject(new TypeError('rejected')));
    assert.equal(rejected.data, null);
    assert.ok(rejected.error instanceof TypeError);
    assert.equal(rejected.error.message, 'rejected');
})

test('tryCatch.withError preserves custom error types', async () => {
    class CustomError extends Error {
        readonly code = 7;
    }
    const catchCustom = tryCatch.withError<CustomError>();

    const syncSuccess = catchCustom(() => 5);
    assert.deepEqual(syncSuccess, { data: 5, error: null });

    const syncFailure = catchCustom((): number => {
        throw new CustomError('sync custom');
    });
    assert.equal(syncFailure.data, null);
    const syncError = syncFailure.error;
    assert.ok(syncError instanceof CustomError);
    assert.equal(syncError.code, 7);

    const asyncFailure = await catchCustom(async () => {
        throw new CustomError('async custom');
    });
    assert.equal(asyncFailure.data, null);
    const asyncError = asyncFailure.error;
    assert.ok(asyncError instanceof CustomError);
    assert.equal(asyncError.message, 'async custom');
})

test('ThrottleStream rejects non-positive and non-finite byte rates', () => {
    for (const rate of [0, -1, NaN, Infinity, -Infinity]) {
        assert.throws(
            () => new ThrottleStream(rate),
            /ThrottleStream: invalid bytesPerSecond/,
            String(rate),
        );
    }
})

test('ThrottleStream passes chunks through unchanged below the delay threshold', async () => {
    const stream = new ThrottleStream(1_000_000_000);
    const chunks: Buffer[] = [];
    stream.on('data', (chunk) => chunks.push(Buffer.from(chunk)));

    await new Promise<void>((resolve, reject) => {
        stream.on('error', reject);
        stream.on('end', resolve);
        stream.write(Buffer.from('hello '));
        stream.write('world');
        stream.end();
    });

    assert.equal(Buffer.concat(chunks).toString(), 'hello world');
})

test('ThrottleStream delays chunks that exceed the configured rate', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 });
    t.after(() => t.mock.timers.reset());

    const stream = new ThrottleStream(1000);
    const chunks: Buffer[] = [];
    stream.on('data', (chunk) => chunks.push(Buffer.from(chunk)));

    let callbackCalled = false;
    stream.write(Buffer.alloc(50, 'a'), () => {
        callbackCalled = true;
    });
    assert.equal(callbackCalled, false);
    t.mock.timers.tick(49);
    assert.equal(callbackCalled, false);
    t.mock.timers.tick(1);
    assert.equal(callbackCalled, true);
    assert.ok(Buffer.concat(chunks).equals(Buffer.alloc(50, 'a')));
    stream.end();
})