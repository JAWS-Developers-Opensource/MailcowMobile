/**
 * Design tokens shared with MailcowClient (src/ui/App.css).
 * Ink rail, paper sheets, and the yolk yellow of the logo's envelope as the only accent.
 */
export const Colors = {
  light: {
    canvas: '#e8ebe6',
    surface: '#ffffff',
    surface2: '#f5f7f3',
    surface3: '#eaeee7',
    text: '#171b18',
    text2: '#525b54',
    line: '#dce1d9',
    lineStrong: '#858f87',
    accent: '#ffc629',
    onAccent: '#1a1503',
    wash: '#fff1c7',
    link: '#17634a',
    danger: '#ad2620',
    dangerWash: '#fdebe8',
    ok: '#17634a',
    scrim: 'rgba(15,20,15,0.5)',
    segment: '#ffffff',
    rail: '#151a17',
    railText: '#a9b3ab',
  },
  dark: {
    canvas: '#0e110f',
    surface: '#181c19',
    surface2: '#1e2320',
    surface3: '#2a302c',
    text: '#edf1ec',
    text2: '#a5afa7',
    line: '#2b322d',
    lineStrong: '#6d776f',
    accent: '#ffcb3d',
    onAccent: '#1a1503',
    wash: '#3a3217',
    link: '#ffd15c',
    danger: '#ff9d94',
    dangerWash: '#3d211f',
    ok: '#7fd3ae',
    scrim: 'rgba(0,0,0,0.65)',
    segment: '#465049',
    rail: '#0e110f',
    railText: '#a9b3ab',
  },
};

export type Theme = (typeof Colors)['light'];

export const Radius = { sheet: 14, control: 9, dialog: 18, row: 11 };

/** One font file per weight: Android does not synthesise weights for custom fonts. */
export const Fonts = {
  regular: 'InstrumentSans_400Regular',
  medium: 'InstrumentSans_500Medium',
  semibold: 'InstrumentSans_600SemiBold',
  bold: 'InstrumentSans_700Bold',
} as const;
