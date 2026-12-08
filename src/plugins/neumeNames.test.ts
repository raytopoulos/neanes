import i18next from 'i18next';
import { beforeAll, describe, expect, it } from 'vitest';

import { initializeI18n } from '@/i18n';

import { neumeNames } from './neumeNames';

describe('neume names for plugins', () => {
  beforeAll(async () => {
    await initializeI18n({ lng: 'en' });
  });

  it('names glyphs as the toolbar names their neumes', () => {
    const names = neumeNames(i18next.getFixedT('en'));

    expect(names.oligon).toBe('Oligon');
    // Both positions of the kentima share the name.
    expect(names.oligonKentimaBelow).toBe('Oligon with Kentēma');
    expect(names.oligonKentimaAbove).toBe('Oligon with Kentēma');
    expect(names.klasmaAbove).toBe('Klasma');
    expect(names.fthoraDiatonicPa).toBe('Diatonic Pa');
    expect(names.martyriaDeltaBelow).toBe('Neagie');
    expect(names.agogiGorgi).toBe('Quick');
    expect(names.barlineDouble).toBe('Double');
    expect(names.chroaZygos).toBe('Zygos');
  });

  it('says what a note or number belongs to', () => {
    const names = neumeNames(i18next.getFixedT('en'));

    expect(names.diesis2).toBe('Sharp 2');
    expect(names.yfesis4Secondary).toBe('Flat 4');
    expect(names.measureNumber3).toBe('Measure Number 3');
    expect(names.noteIndicatorPa).toBe('Note Indicator Pa');
    expect(names.isonIndicatorKe).toBe('Ison Indicator Ke');
    expect(names.martyriaNoteZo).toBe('Martyria Zo');
    expect(names.yfenAbove).toBe('Yfen');
    expect(names.isonIndicatorUnison).toBe('Ison Indicator Ison');
  });

  it('leaves out neumes without a name', () => {
    const names = neumeNames(i18next.getFixedT('en'));

    expect(names).not.toHaveProperty('gorthmikon');
  });

  it('follows the language', () => {
    const names = neumeNames(i18next.getFixedT('el'));

    expect(names.petasti).toBe('Πεταστή');
    // Fthora.Zygos and RootSign.Zygos share a value, but not a name.
    expect(names.chroaZygos).toBe(
      i18next.getFixedT('el')(($) => $.model.neume.fthora.zygos, {
        ns: 'model',
      }),
    );
    expect(names.martyriaZygosBelow).toBe(
      i18next.getFixedT('el')(($) => $.model.neume.martyriaSign.zygos, {
        ns: 'model',
      }),
    );
  });
});
