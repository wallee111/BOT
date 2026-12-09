function defaultIsNative() {
  try {
    return Boolean(globalThis.Capacitor?.isNativePlatform?.());
  } catch {
    return false;
  }
}

async function defaultLoadPlugin() {
  return import('@capacitor/haptics');
}

export function createHapticsController({
  isNative = defaultIsNative,
  loadPlugin = defaultLoadPlugin,
} = {}) {
  let pluginPromise = null;

  function getPlugin() {
    if (!pluginPromise) {
      pluginPromise = loadPlugin();
    }
    return pluginPromise;
  }

  async function hapticImpact(level = 'light') {
    if (!isNative()) return;
    try {
      const { Haptics, ImpactStyle } = await getPlugin();
      const style =
        level === 'heavy'
          ? ImpactStyle.Heavy
          : level === 'medium'
          ? ImpactStyle.Medium
          : ImpactStyle.Light;
      await Haptics.impact({ style });
    } catch {
      // Simulator or unsupported device: swallow quietly
    }
  }

  async function hapticSelection() {
    if (!isNative()) return;
    try {
      const { Haptics } = await getPlugin();
      await Haptics.selectionChanged();
    } catch {
      // swallow quietly
    }
  }

  async function hapticNotification(type = 'success') {
    if (!isNative()) return;
    try {
      const { Haptics, NotificationType } = await getPlugin();
      const notifType =
        type === 'error'
          ? NotificationType.Error
          : type === 'warning'
          ? NotificationType.Warning
          : NotificationType.Success;
      await Haptics.notification({ type: notifType });
    } catch {
      // swallow quietly
    }
  }

  return {
    hapticImpact,
    hapticSelection,
    hapticNotification,
  };
}

const defaultHaptics = createHapticsController();

export const hapticImpact = (level) => defaultHaptics.hapticImpact(level);
export const hapticSelection = () => defaultHaptics.hapticSelection();
export const hapticNotification = (type) => defaultHaptics.hapticNotification(type);
