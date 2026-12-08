import { describe, it, expect, vi } from 'vitest';
import { createSerialSaver } from '../../src/lib/serial-saver.js';

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('createSerialSaver', () => {
  it('starts the second save only after the first one ends', async () => {
    const first = deferred();
    const save = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue();
    const saver = createSerialSaver(save);
    saver.run('a');
    saver.run('b');
    await tick();
    expect(save).toHaveBeenCalledTimes(1);
    first.resolve();
    await saver.idle();
    expect(save.mock.calls.map((c) => c[0])).toEqual(['a', 'b']);
  });

  it('saves only the newest waiting value', async () => {
    const first = deferred();
    const save = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue();
    const saver = createSerialSaver(save);
    saver.run('first');
    saver.run('second');
    saver.run('third');
    first.resolve();
    await saver.idle();
    expect(save.mock.calls.map((c) => c[0])).toEqual(['first', 'third']);
  });

  it('is busy until the queue is empty', async () => {
    const first = deferred();
    const second = deferred();
    const saver = createSerialSaver(vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise));
    expect(saver.isBusy()).toBe(false);
    saver.run('a');
    saver.run('b');
    expect(saver.isBusy()).toBe(true);
    first.resolve();
    await tick();
    expect(saver.isBusy()).toBe(true);
    second.resolve();
    await saver.idle();
    expect(saver.isBusy()).toBe(false);
  });

  it('does not let a failed save block the next one', async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error('denied')).mockResolvedValue();
    const saver = createSerialSaver(save);
    await expect(saver.run('a')).rejects.toThrow('denied');
    await saver.run('b');
    expect(save).toHaveBeenCalledTimes(2);
    expect(saver.isBusy()).toBe(false);
  });

  it('resolves a dropped call when the save that replaced it ends', async () => {
    const first = deferred();
    const save = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue();
    const saver = createSerialSaver(save);
    saver.run('first');
    const dropped = saver.run('second');
    saver.run('third');
    first.resolve();
    await expect(dropped).resolves.toBeUndefined();
  });

  it('keeps the newest waiting value for each key, in order', async () => {
    const first = deferred();
    const save = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue();
    const saver = createSerialSaver(save);
    saver.run('A1', 'note-a');
    saver.run('B1', 'note-b');
    saver.run('C1', 'note-c');
    saver.run('B2', 'note-b');
    first.resolve();
    await saver.idle();
    expect(save.mock.calls.map((c) => c[0])).toEqual(['A1', 'B2', 'C1']);
  });
});
