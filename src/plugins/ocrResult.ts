import { z } from 'zod';

import { ElementType } from '@/models/Element';
import {
  Accidental,
  Fthora,
  GorgonNeume,
  type Neume,
  QuantitativeNeume,
  TempoSign,
  TimeNeume,
  VocalExpressionNeume,
} from '@/models/Neumes';
import { TextBoxAlignment } from '@/models/ParagraphStyle';
import {
  NeumeMappingService,
  type SbmuflGlyphName,
} from '@/services/NeumeMappingService';

/**
 * The parts of the OCR app's GET_RESULT answer that make a score: the groups of
 * each page in reading order, with their lyrics. Anything else is ignored.
 */
const box = z.tuple([z.number(), z.number(), z.number(), z.number()]);
const text = z.object({ text: z.string().optional() });
const groupSchema = z.object({
  group: z.number().int().nonnegative().optional(),
  type: z.string(),
  line: z.number().optional(),
  box: box.optional(),
  neume: z.string().optional(),
  accidental: z.string().optional(),
  fthora: z.string().optional(),
  gorgon: z.string().optional(),
  time: z.string().optional(),
  quality: z.string().optional(),
  vareia: z.boolean().optional(),
  text: z.string().optional(),
  lyrics: text.optional(),
  melisma: z.boolean().optional(),
});
export const ocrResultSchema = z.object({
  pages: z.array(
    z.object({
      page_area: z.string().nullable().optional(),
      segmentation: z.object({ oligon_width: z.number() }).optional(),
      groups: z.array(groupSchema),
    }),
  ),
});

export type OcrResult = z.input<typeof ocrResultSchema>;
type OcrGroup = z.output<typeof groupSchema>;

/** The group of the OCR result that an element was made from. */
export interface OcrGroupSource {
  /** The index of its page in the result's pages. */
  page: number;
  pageArea: string | null;
  group: number;
}

export interface OcrElementDefinition {
  elementType: ElementType;
  properties: Record<string, string | number | boolean>;
  /** For edit_elements: `g` and the index of the element, with a source. */
  clientId?: string;
  source?: OcrGroupSource;
}

/** The neume of a glyph name, if it is one of the values of `kind`. */
function neume<T extends Neume>(
  kind: Record<string, T>,
  glyph: string | undefined,
): T | undefined {
  if (glyph === undefined) {
    return undefined;
  }
  const value = NeumeMappingService.getReverseMapping(glyph as SbmuflGlyphName);
  return value !== null && (Object.values(kind) as Neume[]).includes(value)
    ? (value as T)
    : undefined;
}

/** Leaves out the properties that are undefined. */
function defined(
  properties: Record<string, string | number | boolean | undefined>,
) {
  return Object.fromEntries(
    Object.entries(properties).filter(([, value]) => value !== undefined),
  ) as Record<string, string | number | boolean>;
}

/**
 * A martyria last on its line, far from the group before it, is placed at the
 * end of the line, as the .byzocr importer does.
 */
function alignsRight(
  group: OcrGroup,
  previous: OcrGroup | undefined,
  next: OcrGroup | undefined,
  oligonWidth: number,
) {
  if (
    previous?.box === undefined ||
    group.box === undefined ||
    previous.line !== group.line ||
    next?.line === group.line
  ) {
    return false;
  }
  return group.box[0] - (previous.box[0] + previous.box[2]) >= oligonWidth * 2;
}

/**
 * The elements of a score made from an OCR result, for edit_elements. Signs
 * that Neanes doesn't know are left out; a note whose neume isn't known is
 * left out with them.
 */
export function ocrElementDefinitions(
  result: z.output<typeof ocrResultSchema>,
): OcrElementDefinition[] {
  const elements: OcrElementDefinition[] = [];
  // The note whose syllable a melisma continues
  let syllable: OcrElementDefinition | null = null;

  result.pages.forEach((page, pageIndex) => {
    const oligonWidth = page.segmentation?.oligon_width ?? 0;
    const signs = page.groups.filter((group) =>
      ['note', 'martyria', 'tempo'].includes(group.type),
    );
    page.groups.forEach((group) => {
      const count = elements.length;
      if (group.type === 'title' && group.text) {
        elements.push({
          elementType: ElementType.TextBox,
          properties: {
            content: group.text,
            alignment: TextBoxAlignment.Center,
          },
        });
      } else if (group.type === 'drop_cap' && group.text) {
        elements.push({
          elementType: ElementType.DropCap,
          properties: { content: group.text },
        });
      } else if (group.type === 'note') {
        const quantitativeNeume = neume(QuantitativeNeume, group.neume);
        if (quantitativeNeume === undefined) {
          return;
        }
        const note: OcrElementDefinition = {
          elementType: ElementType.Note,
          properties: defined({
            quantitativeNeume,
            accidental: neume(Accidental, group.accidental),
            fthora: neume(Fthora, group.fthora),
            gorgonNeume: neume(GorgonNeume, group.gorgon),
            timeNeume: neume(TimeNeume, group.time),
            vocalExpressionNeume: neume(VocalExpressionNeume, group.quality),
            vareia: group.vareia === true ? true : undefined,
          }),
        };
        const lyrics = group.lyrics?.text;
        if (group.melisma && syllable !== null) {
          syllable.properties.isMelisma = true;
          syllable.properties.isMelismaStart = true;
          note.properties.isMelisma = true;
        } else if (lyrics) {
          note.properties.lyrics = lyrics;
          syllable = note;
        } else {
          syllable = null;
        }
        elements.push(note);
      } else if (group.type === 'martyria') {
        const index = signs.indexOf(group);
        elements.push({
          elementType: ElementType.Martyria,
          properties: defined({
            fthora: neume(Fthora, group.fthora),
            alignRight:
              alignsRight(
                group,
                signs[index - 1],
                signs[index + 1],
                oligonWidth,
              ) || undefined,
          }),
        });
      } else if (group.type === 'tempo') {
        const tempo = neume(TempoSign, group.neume);
        if (tempo !== undefined) {
          elements.push({
            elementType: ElementType.Tempo,
            properties: { neume: tempo },
          });
        }
      }
      // Each group makes one element at most
      if (elements.length > count && group.group !== undefined) {
        const element = elements[count];
        element.source = {
          page: pageIndex,
          pageArea: page.page_area ?? null,
          group: group.group,
        };
        element.clientId = `g${count}`;
      }
    });
  });
  return elements;
}
