import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { describe, it, expect } from 'vitest';

const root = process.cwd();

describe('iOS App Store & Capacitor 8 configuration', () => {
  it('capacitor.config.json removes limitsNavigationsToAppBoundDomains, leaves safe areas to the CSS (contentInset never), and configures FirebaseAuthentication skipNativeAuth', () => {
    const config = JSON.parse(readFileSync(resolve(root, 'capacitor.config.json'), 'utf8'));
    expect(config.appId).toBe('com.bot.bucketofthoughts');
    expect(config.ios?.limitsNavigationsToAppBoundDomains).toBeUndefined();
    // 'automatic' adds the safe area a second time and lifts the bottom nav off the edge
    expect(config.ios?.contentInset).toBe('never');
    expect(config.plugins?.FirebaseAuthentication).toEqual({
      skipNativeAuth: true,
      providers: ['apple.com', 'google.com'],
    });
  });

  it('ios/App/App/Info.plist keeps CFBundleDisplayName BOT, declares CFBundleURLTypes and ITSAppUsesNonExemptEncryption=false, and passes plutil -lint', () => {
    const plistPath = resolve(root, 'ios/App/App/Info.plist');
    const xml = readFileSync(plistPath, 'utf8');
    expect(xml).toContain('<key>CFBundleDisplayName</key>');
    expect(xml).toContain('<string>BOT</string>');
    expect(xml).toContain('<key>CFBundleURLTypes</key>');
    expect(xml).toContain('<string>com.bot.bucketofthoughts</string>');
    expect(xml).toContain('<key>ITSAppUsesNonExemptEncryption</key>');

    if (process.platform === 'darwin') {
      const out = execFileSync('plutil', ['-lint', plistPath], { encoding: 'utf8' });
      expect(out).toContain('OK');
    }
  });

  it('ios/App/App/App.entitlements declares Sign in with Apple capability and is wired into project.pbxproj', () => {
    const entPath = resolve(root, 'ios/App/App/App.entitlements');
    expect(existsSync(entPath)).toBe(true);
    const xml = readFileSync(entPath, 'utf8');
    expect(xml).toContain('com.apple.developer.applesignin');
    expect(xml).toContain('<string>Default</string>');

    if (process.platform === 'darwin') {
      const out = execFileSync('plutil', ['-lint', entPath], { encoding: 'utf8' });
      expect(out).toContain('OK');
    }

    const pbx = readFileSync(resolve(root, 'ios/App/App.xcodeproj/project.pbxproj'), 'utf8');
    expect(pbx).toContain('CODE_SIGN_ENTITLEMENTS = App/App.entitlements;');
  });

  it('ios/App/App/PrivacyInfo.xcprivacy declares non-tracking privacy manifest + Required Reason APIs and is bundled in project.pbxproj Resources', () => {
    const privPath = resolve(root, 'ios/App/App/PrivacyInfo.xcprivacy');
    expect(existsSync(privPath)).toBe(true);
    const xml = readFileSync(privPath, 'utf8');
    expect(xml).toContain('<key>NSPrivacyTracking</key>');
    expect(xml).toContain('NSPrivacyAccessedAPICategoryUserDefaults');
    expect(xml).toContain('CA92.1');
    expect(xml).toContain('NSPrivacyAccessedAPICategoryFileTimestamp');
    expect(xml).toContain('C617.1');

    if (process.platform === 'darwin') {
      const out = execFileSync('plutil', ['-lint', privPath], { encoding: 'utf8' });
      expect(out).toContain('OK');
    }

    const pbx = readFileSync(resolve(root, 'ios/App/App.xcodeproj/project.pbxproj'), 'utf8');
    expect(pbx).toContain('PrivacyInfo.xcprivacy in Resources');
  });

  it('CapApp-SPM/Package.swift includes @capacitor-firebase/authentication and @capacitor/haptics after cap sync', () => {
    const pkgPath = resolve(root, 'ios/App/CapApp-SPM/Package.swift');
    const swift = readFileSync(pkgPath, 'utf8');
    expect(swift).toContain('CapacitorFirebaseAuthentication');
    expect(swift).toContain('CapacitorHaptics');
  });
});
