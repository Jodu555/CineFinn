import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { bytesToUnit, formatBytes } from '../src/bytes.ts';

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