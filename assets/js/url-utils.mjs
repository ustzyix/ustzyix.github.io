/* URL decoding helpers shared by browser runtime and Node tests. */
export const safeDecode = (value) => {
  const input = String(value ?? "");
  try {
    return decodeURIComponent(input);
  } catch {
    return input;
  }
};
