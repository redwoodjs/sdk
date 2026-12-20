export const memoizeOnId = <Result>(
  fn: (id: string) => Result,
  results: Record<string, Result> = {},
) => {
  const hasOwnProperty = Object.prototype.hasOwnProperty;

  const memoizedFn = (id: string) => {
    if (hasOwnProperty.call(results, id)) {
      return results[id];
    }
    return (results[id] = fn(id));
  };

  return memoizedFn;
};
