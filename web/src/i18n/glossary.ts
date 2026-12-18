/**
 * Glossary: the business words that must read the same on every screen (SRS NFR-USE-04).
 *
 * Screens never spell these words themselves. messages.ts points at these entries,
 * so changing a word here changes it everywhere, in both languages.
 */
export const glossary = {
  realStock: { en: 'Real stock', bn: 'আসল স্টক' },
  shownStock: { en: 'Shown stock', bn: 'দেখানো স্টক' },
  lot: { en: 'Lot', bn: 'লট' },
  lotsAndBags: { en: 'Lots & bags', bn: 'লট ও ব্যাগ' },
  packBatch: { en: 'Pack batch', bn: 'প্যাক ব্যাচ' },
  sellingName: { en: 'Selling name', bn: 'বিক্রয় নাম' },
  germination: { en: 'Germination', bn: 'অঙ্কুরোদগম' },
  retestDue: { en: 'Retest due', bn: 'পুনঃপরীক্ষা বাকি' },
  fifo: { en: 'FIFO', bn: 'FIFO' },
  landedCost: { en: 'Landed cost', bn: 'পৌঁছানো খরচ' },
} as const
