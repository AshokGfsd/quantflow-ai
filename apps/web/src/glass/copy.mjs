// Copies text and reports what really happened. Success is returned only after the clipboard accepted the text.
export async function copyText(text, clipboard = globalThis.navigator?.clipboard) {
  if (typeof text !== 'string' || !text) return {ok: false, reason: 'Nothing to copy.'};
  if (!clipboard?.writeText) return {ok: false, reason: 'This browser does not allow copying here. Select the text and copy it.'};
  try { await clipboard.writeText(text); return {ok: true}; }
  catch { return {ok: false, reason: 'The browser refused to copy. Select the text and copy it.'}; }
}
