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
  const scripts = [config.scramjetBundlePath, config.scramjetControllerApiPath,
    config.scramjetUtilsBundlePath, config.libcurlClientPath];
  for (const url of scripts) {
    const link = document.createElement('link');
    link.rel = 'preload';
    link.as = 'script';
    link.href = url;
    document.head.append(link);
  }

  await navigator.serviceWorker.register(config.swPath, { type: 'classic', updateViaCache: 'none' });
  const registration = await navigator.serviceWorker.ready;
  const serviceworker = registration.active;
  if (!serviceworker) throw new Error('Service worker did not activate');

  for (const url of scripts) await loadScript(url);

  const wisp = `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}${config.wispPath}`;
  const transport = new window.LibcurlTransport.LibcurlClient({ wisp });
  const { Controller, config: controllerConfig } = window.$scramjetController;
  controllerConfig.injectPath = config.scramjetControllerInjectPath;
  controllerConfig.wasmPath = config.scramjetWasmPath;
  controllerConfig.scramjetPath = config.scramjetBundlePath;
  return new Controller({ serviceworker, transport });
}
