/* Lifecycle registry for mounted project views. */
const controllers = new WeakMap();

export function registerViewLifecycle(viewEl, controller = {}) {
  if (!viewEl) return controller;

  const previous = controllers.get(viewEl);
  if (previous && previous !== controller) {
    previous.destroy?.();
  }

  controllers.set(viewEl, controller);
  return controller;
}

export function suspendView(viewEl) {
  controllers.get(viewEl)?.suspend?.();
}

export function resumeView(viewEl) {
  controllers.get(viewEl)?.resume?.();
}

export function destroyView(viewEl) {
  if (!viewEl) return;

  const controller = controllers.get(viewEl);
  controllers.delete(viewEl);
  try {
    controller?.destroy?.();
  } finally {
    viewEl.remove();
  }
}
