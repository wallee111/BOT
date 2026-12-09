import { describe, it, expect, vi } from 'vitest';
import { createHapticsController } from '../../src/lib/haptics.js';

describe('haptics wrapper (@capacitor/haptics)', () => {
  it('is a quiet no-op on web when isNativePlatform() is false without loading the native plugin', async () => {
    const loadPlugin = vi.fn();
    const haptics = createHapticsController({
      isNative: () => false,
      loadPlugin,
    });

    await expect(haptics.hapticImpact('light')).resolves.toBeUndefined();
    await expect(haptics.hapticSelection()).resolves.toBeUndefined();
    await expect(haptics.hapticNotification('success')).resolves.toBeUndefined();
    expect(loadPlugin).not.toHaveBeenCalled();
  });

  it('calls Capacitor Haptics methods on native iOS and swallows simulator/hardware rejections', async () => {
    const fakePlugin = {
      Haptics: {
        impact: vi.fn(async () => {}),
        selectionChanged: vi.fn(async () => {}),
        notification: vi.fn(async () => {
          throw new Error('Simulator haptics unavailable');
        }),
      },
      ImpactStyle: {
        Light: 'LIGHT',
        Medium: 'MEDIUM',
        Heavy: 'HEAVY',
      },
      NotificationType: {
        Success: 'SUCCESS',
        Warning: 'WARNING',
        Error: 'ERROR',
      },
    };

    const haptics = createHapticsController({
      isNative: () => true,
      loadPlugin: vi.fn(async () => fakePlugin),
    });

    await haptics.hapticImpact('light');
    expect(fakePlugin.Haptics.impact).toHaveBeenCalledWith({ style: 'LIGHT' });

    await haptics.hapticImpact('medium');
    expect(fakePlugin.Haptics.impact).toHaveBeenCalledWith({ style: 'MEDIUM' });

    await haptics.hapticSelection();
    expect(fakePlugin.Haptics.selectionChanged).toHaveBeenCalledTimes(1);

    // Hardware/simulator rejection must never bubble up into UI event handlers
    await expect(haptics.hapticNotification('success')).resolves.toBeUndefined();
  });
});
