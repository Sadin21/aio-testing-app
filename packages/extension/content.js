// AIO Testing App Chrome Extension — Content Script DOM Recorder
(() => {
  let active = false;

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === 'SET_RECORDING_STATUS') {
      active = Boolean(msg.isRecording);
    }
  });

  function buildSelectors(el) {
    if (!el || !el.tagName) return {};
    const tag = el.tagName.toLowerCase();
    const testId = el.getAttribute('data-testid') || el.getAttribute('data-test');
    const name = el.getAttribute('name');
    const aria = el.getAttribute('aria-label');
    const placeholder = el.getAttribute('placeholder');
    let primary = '';
    if (testId) primary = `[data-testid="${testId.replace(/"/g, '\\"')}"]`;
    else if (el.id) primary = `#${CSS.escape(el.id)}`;
    else if (name) primary = `${tag}[name="${name.replace(/"/g, '\\"')}"]`;
    else if (placeholder) primary = `${tag}[placeholder="${placeholder.replace(/"/g, '\\"')}"]`;
    const ariaSel = aria ? `[aria-label="${aria.replace(/"/g, '\\"')}"]` : undefined;
    return { primary: primary || tag, aria: ariaSel, css: primary || tag };
  }

  document.addEventListener(
    'click',
    (e) => {
      if (!active) return;
      const el = e.target;
      if (!el || !el.getAttribute) return;
      const selectors = buildSelectors(el);
      chrome.runtime.sendMessage({
        type: 'DOM_EVENT',
        payload: {
          type: 'click',
          selector: selectors.primary,
          target: { tagName: el.tagName.toLowerCase(), text: (el.innerText || '').trim().slice(0, 80), selectors }
        }
      });
    },
    true
  );

  document.addEventListener(
    'change',
    (e) => {
      if (!active) return;
      const el = e.target;
      if (!el || !el.getAttribute) return;
      const tag = el.tagName.toLowerCase();
      const selectors = buildSelectors(el);
      const stepType = tag === 'select' ? 'select' : el.type === 'checkbox' || el.type === 'radio' ? 'toggle' : 'input';
      const val = stepType === 'toggle' ? String(Boolean(el.checked)) : el.value || '';
      chrome.runtime.sendMessage({
        type: 'DOM_EVENT',
        payload: { type: stepType, selector: selectors.primary, value: val, target: { tagName: tag, selectors } }
      });
    },
    true
  );
})();
