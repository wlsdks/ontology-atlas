import { afterEach, describe, expect, it } from 'vitest';

import { moruShownPreference, moruSizePreference } from '@/features/moru';

import { moruOnScreenPreference, writeMoruOnScreen } from './moru-on-screen';

describe('Moru on the screen as one choice', () => {
  afterEach(() => window.localStorage.clear());

  it('keeps the size he had under his face alone, so his own menu brings him back as he was', () => {
    writeMoruOnScreen('large');
    writeMoruOnScreen('faceOnly');
    expect(moruShownPreference.read()).toBe(false);
    expect(moruSizePreference.read()).toBe('large');
    expect(moruOnScreenPreference.value!.read()).toBe('faceOnly');
    moruShownPreference.write(true);
    expect(moruOnScreenPreference.value!.read()).toBe('large');
  });

  it('reset puts both preferences back', () => {
    writeMoruOnScreen('small');
    writeMoruOnScreen('faceOnly');
    expect(moruOnScreenPreference.isChanged()).toBe(true);
    moruOnScreenPreference.reset();
    expect(moruShownPreference.read()).toBe(true);
    expect(moruOnScreenPreference.value!.read()).toBe(moruOnScreenPreference.value!.fallback);
    expect(moruOnScreenPreference.isChanged()).toBe(false);
  });
});
