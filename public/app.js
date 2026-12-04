const form = document.querySelector('#address-form');
const address = document.querySelector('#address');
const status = document.querySelector('#status');
const viewer = document.querySelector('#viewer');
const container = document.querySelector('#frame-container');
const currentUrl = document.querySelector('#current-url');
let controllerPromise;
let frame;

function normalize(value) {
  const input = value.trim();
  if (!input) throw new Error('Enter a website or search.');
  let url;
  try { url = new URL(input); } catch { /* Try a hostname or search. */ }
  if (!url && /^[^\s/]+\.[^\s]+/.test(input)) {
    try { url = new URL(`https://${input}`); } catch { /* Search below. */ }
  }
  if (!url) return `https://www.google.com/search?q=${encodeURIComponent(input)}`;
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('Only HTTP and HTTPS websites are supported.');
  return url.href;
}

async function openPage(value) {
  const url = normalize(value);
  status.textContent = 'Connecting…';
  if (!controllerPromise) controllerPromise = initBootstrap();
  const controller = await controllerPromise;
  await controller.wait();
  if (!frame) {
    frame = controller.createFrame();
    const currentFrame = frame;
    frame.element.addEventListener('load', () => {
      if (frame !== currentFrame) return;
      try {
        const loaded = new URL(currentFrame.element.contentWindow.location.href);
        if (!loaded.pathname.startsWith(currentFrame.prefix)) return;
        const target = new URL(currentFrame.controller.config.codec.decode(
          loaded.pathname.slice(currentFrame.prefix.length)));
        if (target.protocol !== 'http:' && target.protocol !== 'https:') return;
        if (loaded.hash && !target.hash) target.hash = loaded.hash;
        currentUrl.textContent = target.href;
        if (document.activeElement !== address) address.value = target.href;
      } catch { /* The frame may still be loading. */ }
    });
    frame.element.title = 'Proxied website';
    frame.element.setAttribute('width', '100%');
    frame.element.setAttribute('height', '800');
    container.append(frame.element);
  }
  frame.go(url);
  currentUrl.textContent = url;
  address.value = url;
  viewer.hidden = false;
  status.textContent = 'Page opened';
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  try { await openPage(address.value); }
  catch (error) { status.textContent = error.message || 'Unable to open that page.'; }
});
document.querySelector('#back').addEventListener('click', () => frame?.back());
document.querySelector('#forward').addEventListener('click', () => frame?.forward());
document.querySelector('#reload').addEventListener('click', () => frame?.reload());
document.querySelector('#close').addEventListener('click', () => {
  if (frame) {
    frame.element.remove();
    const frames = frame.controller.frames;
    const index = frames.indexOf(frame);
    if (index !== -1) frames.splice(index, 1);
  }
  frame = undefined;
  viewer.hidden = true;
  address.focus();
});
