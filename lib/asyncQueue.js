export function createAsyncQueue() {
  const values = [];
  let resolveNext = null;
  let ended = false;

  function push(v) {
    if (ended) return;
    if (resolveNext) {
      const r = resolveNext;
      resolveNext = null;
      r({ value: v, done: false });
    } else {
      values.push(v);
    }
  }

  function end() {
    ended = true;
    if (resolveNext) {
      const r = resolveNext;
      resolveNext = null;
      r({ value: undefined, done: true });
    }
  }

  const iterable = {
    [Symbol.asyncIterator]() {
      return {
        next() {
          if (values.length) return Promise.resolve({ value: values.shift(), done: false });
          if (ended) return Promise.resolve({ value: undefined, done: true });
          return new Promise((res) => { resolveNext = res; });
        },
        return() {
          ended = true;
          return Promise.resolve({ value: undefined, done: true });
        },
      };
    },
  };

  return { push, end, iterable };
}
