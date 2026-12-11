/** One set of values and labels for Settings and the reader. */
export const READER_FONTS = [
  {value:'Georgia',label:'Georgia'},
  {value:'Palatino',label:'Palatino'},
  {value:'Literata',label:'Literata'},
  {value:'Arial',label:'Arial'},
  {value:'Verdana',label:'Verdana'},
  {value:'monospace',label:'Monospace'},
];

/** Replace retired fonts for saved and imported preferences. */
export const availableReaderFont = (font: string) => font === 'Aptos' ? 'Literata' : font === 'system-ui' ? 'Arial' : font;
