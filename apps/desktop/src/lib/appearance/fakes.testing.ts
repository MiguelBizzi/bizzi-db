export function fakeRoot() {
  const classes = new Set(['dark']);
  const attributes = new Set<string>();
  const vars: Record<string, string> = {};
  return {
    classes,
    attributes,
    vars,
    classList: {
      toggle(name: string, on: boolean) {
        if (on) classes.add(name);
        else classes.delete(name);
      },
    },
    style: {
      setProperty(name: string, value: string) {
        vars[name] = value;
      },
      removeProperty(name: string) {
        delete vars[name];
      },
    },
    setAttribute(name: string) {
      attributes.add(name);
    },
    removeAttribute(name: string) {
      attributes.delete(name);
    },
  };
}

export function fakeStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (key: string) => data[key] ?? null,
    setItem(key: string, value: string) {
      data[key] = value;
    },
  };
}

export function fakeMedia(matches: boolean) {
  const listeners: (() => void)[] = [];
  return {
    matches,
    addEventListener(_type: 'change', listener: () => void) {
      listeners.push(listener);
    },
    change(next: boolean) {
      this.matches = next;
      listeners.forEach((listener) => listener());
    },
  };
}
