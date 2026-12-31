import { describe, expect, it } from 'vitest';
import { detectVisitorDesktopPlatform } from './visitor-platform';

describe('detectVisitorDesktopPlatform', () => {
  it('recognises Windows from every mainstream Windows UA', () => {
    for (const ua of [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:127.0) Gecko/20100101 Firefox/127.0',
    ]) {
      expect(detectVisitorDesktopPlatform(ua)).toBe('windows');
    }
  });

  it('defaults a Mac and an empty UA to mac', () => {
    for (const ua of [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
      '',
    ]) {
      expect(detectVisitorDesktopPlatform(ua)).toBe('mac');
    }
  });

  it('tells an iPad, whose browser says it is a Mac, by its touch points', () => {
    const ua = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15';
    expect(detectVisitorDesktopPlatform(ua, 5)).toBe('handheld');
    expect(detectVisitorDesktopPlatform(ua, 0)).toBe('mac');
  });

  it('knows an iPad that names itself, too', () => {
    expect(detectVisitorDesktopPlatform('Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1')).toBe('handheld');
  });

  it.each([
    ['KakaoTalk on an iPhone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 11.4.0'],
    ['KakaoTalk on Android', 'Mozilla/5.0 (Linux; Android 14; SM-S921N; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/140.0.0.0 Mobile Safari/537.36 KAKAOTALK/11.4.0 (INAPP)'],
    ['Instagram', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0.0.0'],
    ['Facebook', 'Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/140.0.0.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/480.0.0.0.0;]'],
  ])('knows a phone in the browser of an app: %s', (_, ua) => {
    expect(detectVisitorDesktopPlatform(ua)).toBe('handheld');
  });

  it('tells Linux x64 from Arm Linux', () => {
    expect(detectVisitorDesktopPlatform('Mozilla/5.0 (X11; Linux x86_64; rv:127.0) Gecko/20100101 Firefox/127.0')).toBe('linux');
    expect(detectVisitorDesktopPlatform('Mozilla/5.0 (X11; Linux aarch64; rv:127.0) Gecko/20100101 Firefox/127.0')).toBe('linux-arm');
  });

  it('offers no file of another system to a computer it does not know', () => {
    for (const ua of ['Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36', 'Mozilla/5.0 (X11; FreeBSD amd64; rv:127.0) Gecko/20100101 Firefox/127.0']) {
      expect(detectVisitorDesktopPlatform(ua)).toBe('unknown');
    }
  });

  it('recognises a phone and an Android tablet as handheld', () => {
    for (const ua of [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
      // A tablet omits `Mobile`, and it still installs no desktop file.
      'Mozilla/5.0 (Linux; Android 14; SM-X910) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    ]) {
      expect(detectVisitorDesktopPlatform(ua)).toBe('handheld');
    }
  });
});
