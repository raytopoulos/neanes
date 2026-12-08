import type { TFunction } from 'i18next';

import type { ModelSelector } from '@/models/NeumeI18nMappings';
import {
  getFthoraLabelSelector,
  getGorgonNeumeLabelSelector,
  getIsonLabelSelector,
  getMeasureBarLabelSelector,
  getModeSignLabelSelector,
  getNoteIndicatorLabelSelector,
  getNoteLabelSelector,
  getQuantitativeNeumeLabelSelector,
  getTempoSignLabelSelector,
  getTimeNeumeLabelSelector,
  getVocalExpressionNeumeLabelSelector,
  ROOT_SIGN_LABEL_SELECTORS,
} from '@/models/NeumeI18nMappings';
import type { Neume } from '@/models/Neumes';
import {
  Accidental,
  Fthora,
  GorgonNeume,
  Ison,
  MeasureBar,
  MeasureNumber,
  ModeSign,
  Note,
  NoteIndicator,
  QuantitativeNeume,
  RootSign,
  TempoSign,
  Tie,
  TimeNeume,
  VocalExpressionNeume,
} from '@/models/Neumes';
import type { NeumeMapping } from '@/services/NeumeMappingService';
import { NeumeMappingService } from '@/services/NeumeMappingService';

/**
 * The names of the neumes in the current language, by SBMuFL glyph name, for
 * plugins that know neumes by their glyphs. The names are those of the
 * toolbar; glyphs of neumes without a name (letters, some mode signs) are left
 * out. Glyphs of a neume in another position share its name.
 */
export function neumeNames(t: TFunction): Record<string, string> {
  const model = (selector: ModelSelector) => t(selector, { ns: 'model' });

  // Fthora.Zygos and RootSign.Zygos share the value 'Zygos', so the glyph
  // mapping, keyed by value, has only the second one's glyph for both. Their
  // glyphs are named here, and the shared value is skipped below.
  const names: Record<string, string> = {
    chroaZygos: model(getFthoraLabelSelector(Fthora.Zygos)),
    martyriaZygosBelow: model(ROOT_SIGN_LABEL_SELECTORS[RootSign.Zygos]),
  };

  // Each enum is named with its own table.
  function each<T extends Neume>(
    values: Record<string, T>,
    name: (neume: T, glyphName: string) => string | null,
  ) {
    for (const neume of Object.values(values)) {
      if (neume === Fthora.Zygos) {
        continue;
      }
      // Some values are only used through a replacement and have no glyph.
      const mapping = NeumeMappingService.getMapping(neume) as
        NeumeMapping | undefined;
      if (mapping && !(mapping.glyphName in names)) {
        const value = name(neume, mapping.glyphName);
        if (value !== null) {
          names[mapping.glyphName] = value;
        }
      }
    }
  }

  each(QuantitativeNeume, (n) => model(getQuantitativeNeumeLabelSelector(n)));
  each(TimeNeume, (n) => model(getTimeNeumeLabelSelector(n)));
  each(GorgonNeume, (n) => model(getGorgonNeumeLabelSelector(n)));
  each(VocalExpressionNeume, (n) =>
    model(getVocalExpressionNeumeLabelSelector(n)),
  );
  each(Fthora, (n) => model(getFthoraLabelSelector(n)));
  each(RootSign, (n) => model(ROOT_SIGN_LABEL_SELECTORS[n]));
  each(TempoSign, (n) => model(getTempoSignLabelSelector(n)));
  each(MeasureBar, (n) => model(getMeasureBarLabelSelector(n)));
  each(ModeSign, (n) => {
    const selector = getModeSignLabelSelector(n);
    return selector && model(selector);
  });
  each(Tie, () => model(($) => $.model.neume.vocalExpression.yfen));

  // These are named by their note alone, which says little out of the
  // toolbar, so the kind of sign comes first.
  const martyria = t(($) => $.toolbar.main.martyria, { ns: 'toolbar' });
  each(Note, (n) => `${martyria} ${model(getNoteLabelSelector(n))}`);
  const noteIndicator = t(($) => $.toolbar.neume.noteIndicator, {
    ns: 'toolbar',
  });
  each(
    NoteIndicator,
    (n) => `${noteIndicator} ${model(getNoteIndicatorLabelSelector(n))}`,
  );
  const isonIndicator = t(($) => $.toolbar.neume.isonIndicator, {
    ns: 'toolbar',
  });
  each(Ison, (n) => {
    // The unison indicator is an ison.
    const selector =
      getIsonLabelSelector(n) ??
      (($: Parameters<ModelSelector>[0]) => $.model.neume.quantitative.ison);
    return `${isonIndicator} ${model(selector)}`;
  });

  // The number of a sharp, flat or measure number is in its glyph name.
  const sharp = t(($) => $.toolbar.neume.sharp, { ns: 'toolbar' });
  const flat = t(($) => $.toolbar.neume.flat, { ns: 'toolbar' });
  each(
    Accidental,
    (n, glyphName) =>
      `${n.startsWith('Sharp') ? sharp : flat} ${/\d/.exec(glyphName)![0]}`,
  );
  const measureNumber = t(($) => $.toolbar.neume.measureNumber, {
    ns: 'toolbar',
  });
  each(
    MeasureNumber,
    (_, glyphName) => `${measureNumber} ${/\d/.exec(glyphName)![0]}`,
  );
  return names;
}
