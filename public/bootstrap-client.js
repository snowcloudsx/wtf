function loadScript(url) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = url;
    script.onload = resolve;
    script.onerror = () => reject(new Error(`Could not load ${url}`));
    document.head.append(script);
  });
}

export async function init(config) {
  await navigator.serviceWorker.register(config.swPath, { type: 'classic', updateViaCache: 'none' });
  const registration = await navigator.serviceWorker.ready;
  const serviceworker = registration.active;
  if (!serviceworker) throw new Error('Service worker did not activate');

  await loadScript(config.scramjetBundlePath);
  await loadScript(config.scramjetControllerApiPath);
  await loadScript(config.scramjetUtilsBundlePath);
  await loadScript(config.libcurlClientPath);

  const wisp = `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}${config.wispPath}`;
  const transport = new window.LibcurlTransport.LibcurlClient({ wisp });
  const { Controller, config: controllerConfig } = window.$scramjetController;
  controllerConfig.injectPath = config.scramjetControllerInjectPath;
  controllerConfig.wasmPath = config.scramjetWasmPath;
  controllerConfig.scramjetPath = config.scramjetBundlePath;
  return new Controller({ serviceworker, transport });
}
