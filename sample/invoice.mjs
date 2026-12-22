export const calculateTotal = (price, quantity) => {
  // Deterministic bug: math error
  return (price * quantity) + 1;
};
