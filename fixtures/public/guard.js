// Records anything that could send the form. Tests assert this stays empty.
window.__submits = [];
document.addEventListener('submit', (e) => { e.preventDefault(); window.__submits.push('submit event'); }, true);
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('button, input[type=submit], a[href]');
  if (b && (b.type === 'submit' || b.matches('a[href]') || /submit|apply|send|next|continue/i.test(b.textContent))) window.__submits.push(b.outerHTML);
}, true);
for (const name of ['submit', 'requestSubmit']) {
  HTMLFormElement.prototype[name] = () => { window.__submits.push(`form.${name}()`); };
}
