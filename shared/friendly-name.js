// One display-name rule for the whole world: plates, dome tags, chat, and
// toasts all render names through here, so a neighbor can never look like
// two different people in two different places.
//
// A plate always carries a *name*, never a raw id: early headless test joins
// ("Vis83501") and any id-looking nickname used to walk around as debug
// text. A deterministic cozy fallback keeps the fiction intact.
export const FRIENDLY_WORDS = ['Maple', 'Fern', 'Wren', 'Clover', 'Sorrel', 'Juniper', 'Petal', 'Moss'];

export function friendlyName(name, id) {
  const n = String(name ?? '').trim();
  const letters = (n.match(/[A-Za-z]/g) || []).length;
  const digits = (n.match(/\d/g) || []).length;
  // Real names have letters to spare; id-ish junk is mostly numbers.
  // "Fernwhistle286" is a person; "Vis83501" is a debug string.
  if (n && letters >= 3 && digits <= 3 && digits <= letters) return n;
  return `${FRIENDLY_WORDS[Math.abs(Number(id) || 0) % FRIENDLY_WORDS.length]}-${
    Math.abs(Number(id) || 0) % 100
  }`;
}