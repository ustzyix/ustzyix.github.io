/* Concurrent, deduplicated loading for project data modules. */

export function createModuleLoader(importer = (specifier) => import(specifier)) {
  if (typeof importer !== "function") {
    throw new TypeError("Module importer must be a function.");
  }

  const pending = new Map();

  return function loadModule(specifier) {
    if (typeof specifier !== "string" || !specifier.trim()) {
      return Promise.reject(
        new TypeError("Module specifier must be a non-empty string.")
      );
    }

    if (!pending.has(specifier)) {
      const task = Promise.resolve()
        .then(() => importer(specifier))
        .then((module) => {
          const detail = module?.default ?? module;

          if (
            !detail ||
            typeof detail !== "object" ||
            Array.isArray(detail)
          ) {
            throw new TypeError(
              `Module "${specifier}" must export an object.`
            );
          }

          return detail;
        })
        .catch((error) => {
          if (pending.get(specifier) === task) {
            pending.delete(specifier);
          }
          throw error;
        });

      pending.set(specifier, task);
    }

    return pending.get(specifier);
  };
}
