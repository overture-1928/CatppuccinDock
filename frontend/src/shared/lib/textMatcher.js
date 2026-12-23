const initials = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'.normalize('NFKC');

export function fold(text) {
  return text.normalize('NFKC').toLocaleLowerCase().trim();
}

export function shorthand(text) {
  // A Hangul initial spans 21 vowels × 28 possible final consonants.
  return text.replace(/\s+/g, '').replace(/[가-힣]/g, ch =>
    initials[Math.floor((ch.charCodeAt(0) - 0xac00) / (21 * 28))]);
}

export function textMatcher(input) {
  const terms = fold(input).split(/\s+/).filter(Boolean);
  return (value, record) => {
    const indexed = record?.context === value;
    const text = indexed ? value : fold(value);
    let short;
    return terms.every(term => {
      if (text.includes(term)) return true;
      if (!/^[ᄀ-ᄒ]+$/.test(term)) return false;
      short ??= indexed ? (record.short ??= shorthand(text)) : shorthand(text);
      return short.includes(term);
    });
  };
}
