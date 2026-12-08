import { describe, expect, it } from 'vitest';

import { ElementType } from '@/models/Element';
import {
  Accidental,
  Fthora,
  GorgonNeume,
  QuantitativeNeume,
  TimeNeume,
} from '@/models/Neumes';

import { ocrElementDefinitions, ocrResultSchema } from './ocrResult';

function elements(groups: unknown[], oligonWidth = 40) {
  return ocrElementDefinitions(
    ocrResultSchema.parse({
      pages: [{ segmentation: { oligon_width: oligonWidth }, groups }],
    }),
  );
}

describe('ocrElementDefinitions', () => {
  it('makes notes with their signs', () => {
    expect(
      elements([
        {
          type: 'note',
          line: 0,
          neume: 'oligon',
          gorgon: 'gorgonAbove',
          time: 'klasmaAbove',
          accidental: 'diesis2',
          fthora: 'fthoraDiatonicPaAbove',
          vareia: true,
          items: { base: 3 },
        },
      ]),
    ).toEqual([
      {
        elementType: ElementType.Note,
        properties: {
          quantitativeNeume: QuantitativeNeume.Oligon,
          gorgonNeume: GorgonNeume.Gorgon_Top,
          timeNeume: TimeNeume.Klasma_Top,
          accidental: Accidental.Sharp_2_Left,
          fthora: Fthora.DiatonicPa_Top,
          vareia: true,
        },
      },
    ]);
  });

  it('leaves out signs and notes that Neanes does not know', () => {
    expect(
      elements([
        { type: 'note', neume: 'oligon', gorgon: 'notAGlyph' },
        { type: 'note', neume: 'notAGlyph' },
        // A glyph of another kind of neume
        { type: 'note', neume: 'gorgonAbove' },
        { type: 'tempo', neume: 'notAGlyph' },
      ]),
    ).toEqual([
      {
        elementType: ElementType.Note,
        properties: { quantitativeNeume: QuantitativeNeume.Oligon },
      },
    ]);
  });

  it('puts lyrics, melismata, the title and drop caps in', () => {
    const result = elements([
      { type: 'title', text: 'Title\nSecond line' },
      { type: 'drop_cap', text: 'Α' },
      { type: 'note', neume: 'ison', lyrics: { text: 'ξι' } },
      { type: 'note', neume: 'oligon', melisma: true },
      { type: 'note', neume: 'apostrofos', melisma: true },
      { type: 'note', neume: 'ison', lyrics: {} },
      { type: 'note', neume: 'ison', melisma: true },
      // Without text, as when lyrics were not read
      { type: 'drop_cap' },
    ]);
    expect(result.map((element) => element.properties)).toEqual([
      { content: 'Title\nSecond line', alignment: 'center' },
      { content: 'Α' },
      {
        quantitativeNeume: QuantitativeNeume.Ison,
        lyrics: 'ξι',
        isMelisma: true,
        isMelismaStart: true,
      },
      { quantitativeNeume: QuantitativeNeume.Oligon, isMelisma: true },
      { quantitativeNeume: QuantitativeNeume.Apostrophos, isMelisma: true },
      { quantitativeNeume: QuantitativeNeume.Ison },
      { quantitativeNeume: QuantitativeNeume.Ison },
    ]);
    expect(result.map((element) => element.elementType)).toEqual([
      ElementType.TextBox,
      ElementType.DropCap,
      ElementType.Note,
      ElementType.Note,
      ElementType.Note,
      ElementType.Note,
      ElementType.Note,
    ]);
  });

  it('tells which group each element came from', () => {
    const result = ocrElementDefinitions(
      ocrResultSchema.parse({
        pages: [
          {
            page_area: 'left',
            groups: [
              { group: 0, type: 'title' },
              { group: 1, type: 'note', neume: 'ison' },
              // Left out, as Neanes doesn't know its neume
              { group: 2, type: 'note', neume: 'notAGlyph' },
            ],
          },
          { groups: [{ group: 0, type: 'note', neume: 'oligon' }] },
        ],
      }),
    );
    expect(
      result.map(({ clientId, source }) => ({ clientId, source })),
    ).toEqual([
      { clientId: 'g0', source: { page: 0, pageArea: 'left', group: 1 } },
      { clientId: 'g1', source: { page: 1, pageArea: null, group: 0 } },
    ]);
  });

  it('aligns a martyria right when it ends a line far from its note', () => {
    const groups = (x: number) => [
      { type: 'note', line: 0, neume: 'ison', box: [0, 0, 40, 40] },
      { type: 'martyria', line: 0, box: [x, 0, 40, 40] },
      { type: 'note', line: 1, neume: 'ison', box: [0, 200, 40, 40] },
    ];
    expect(elements(groups(120))[1].properties).toEqual({ alignRight: true });
    expect(elements(groups(100))[1].properties).toEqual({});
  });
});
